import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { one, all, run } from '../db.js';
import { UPLOAD_DIR } from '../db.js';
import { assertEntity, assertPeriod } from '../auth.js';
import { audit } from '../audit.js';
import { assertPeriodOpen } from './periods.js';
import { badRequest, notFound } from '../util.js';

const r = Router();
const MAX_BYTES = 10 * 1024 * 1024;

/** Resolves the entity and period an object belongs to, for access checks. */
function ownerScope(type, id) {
  const sql = {
    recon: 'SELECT a.entity_id, r.period_id FROM reconciliations r JOIN accounts a ON a.id = r.account_id WHERE r.id = ?',
    journal: 'SELECT entity_id, period_id FROM journal_entries WHERE id = ?',
    task: 'SELECT entity_id, period_id FROM close_tasks WHERE id = ?',
  }[type];
  if (!sql) throw badRequest('Invalid object type');
  const s = one(sql, id);
  if (!s) throw notFound('Object not found');
  return s;
}

function checkAccess(user, type, id) {
  const s = ownerScope(type, id);
  assertEntity(user, s.entity_id);
  assertPeriod(user, s.period_id);
  return s;
}

r.get('/comments', (req, res) => {
  const { owner_type, owner_id } = req.query;
  checkAccess(req.user, owner_type, owner_id);
  res.json(all(
    'SELECT c.*, u.name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id WHERE owner_type = ? AND owner_id = ? ORDER BY c.id',
    owner_type, Number(owner_id),
  ));
});

r.post('/comments', (req, res) => {
  const { owner_type, owner_id, body } = req.body || {};
  const s = checkAccess(req.user, owner_type, owner_id);
  const text = String(body || '').trim();
  if (!text) throw badRequest('Comment cannot be empty');
  if (text.length > 4000) throw badRequest('Comment is too long');
  const { id } = run('INSERT INTO comments (owner_type, owner_id, user_id, body) VALUES (?,?,?,?)', owner_type, Number(owner_id), req.user.id, text);
  audit(req.user.id, 'comment.added', { objectType: owner_type, objectId: Number(owner_id), entityId: s.entity_id, periodId: s.period_id, summary: `Comment: ${text.slice(0, 120)}` });
  res.status(201).json({ id });
});

r.get('/attachments', (req, res) => {
  const { owner_type, owner_id } = req.query;
  checkAccess(req.user, owner_type, owner_id);
  res.json(all(
    `SELECT t.id, t.filename, t.mime, t.size, t.uploaded_at, u.name AS uploaded_by_name FROM attachments t
     LEFT JOIN users u ON u.id = t.uploaded_by WHERE owner_type = ? AND owner_id = ? ORDER BY t.id`,
    owner_type, Number(owner_id),
  ));
});

r.post('/attachments', (req, res) => {
  const { owner_type, owner_id, filename, mime, data } = req.body || {};
  const s = checkAccess(req.user, owner_type, owner_id);
  assertPeriodOpen(s.period_id);
  if (!filename || !data) throw badRequest('File is required');
  const buf = Buffer.from(String(data), 'base64');
  if (!buf.length) throw badRequest('File is empty');
  if (buf.length > MAX_BYTES) throw badRequest('Files must be 10 MB or smaller');
  const safeName = path.basename(String(filename)).replace(/[^\w.\- ()]/g, '_').slice(0, 180);
  const ext = path.extname(safeName).slice(0, 10);
  const stored = `${crypto.randomBytes(16).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const { id } = run(
    'INSERT INTO attachments (owner_type, owner_id, filename, stored_name, mime, size, uploaded_by) VALUES (?,?,?,?,?,?,?)',
    owner_type, Number(owner_id), safeName, stored, mime || 'application/octet-stream', buf.length, req.user.id,
  );
  audit(req.user.id, 'attachment.added', {
    objectType: owner_type, objectId: Number(owner_id), entityId: s.entity_id, periodId: s.period_id,
    summary: `Attached ${safeName} (${Math.ceil(buf.length / 1024)} KB)`, details: { sha256: sha },
  });
  res.status(201).json({ id });
});

r.get('/attachments/:id/download', (req, res) => {
  const t = one('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!t) throw notFound('File not found');
  checkAccess(req.user, t.owner_type, t.owner_id);
  const file = path.join(UPLOAD_DIR, t.stored_name);
  if (!fs.existsSync(file)) throw notFound('File is missing from storage');
  res.setHeader('Content-Type', t.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${t.filename.replace(/"/g, '')}"`);
  fs.createReadStream(file).pipe(res);
});

export default r;
