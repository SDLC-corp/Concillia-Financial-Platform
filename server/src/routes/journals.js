import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, hasCap, assertEntity, assertPeriod, assertSoD, scopeRows } from '../auth.js';
import { audit } from '../audit.js';
import { assertPeriodOpen, getPeriod } from './periods.js';
import {
  nextJeNumber, validateLines, needsReview, applyPostingToRecons, createReversal,
} from '../journalService.js';
import { notFound, badRequest, conflict, forbidden, r2, nowIso, isValidDate, toCsv } from '../util.js';

const r = Router();
const TYPES = ['standard', 'recurring', 'accrual', 'reversing', 'adjusting'];

const JE_SQL = `
  SELECT j.*, e.code AS entity_code, e.currency, p.label AS period_label,
         pr.name AS preparer_name, rv.name AS reviewer_name, ap.name AS approver_name, po.name AS posted_by_name,
         rj.name AS rejected_by_name, src.number AS reversal_of_number
  FROM journal_entries j
  JOIN entities e ON e.id = j.entity_id
  JOIN periods p ON p.id = j.period_id
  LEFT JOIN users pr ON pr.id = j.preparer_id
  LEFT JOIN users rv ON rv.id = j.reviewer_id
  LEFT JOIN users ap ON ap.id = j.approver_id
  LEFT JOIN users po ON po.id = j.posted_by
  LEFT JOIN users rj ON rj.id = j.rejected_by
  LEFT JOIN journal_entries src ON src.id = j.reversal_of`;

function getJe(id, user) {
  const je = one(`${JE_SQL} WHERE j.id = ?`, id);
  if (!je) throw notFound('Journal entry not found');
  if (user) {
    assertEntity(user, je.entity_id);
    assertPeriod(user, je.period_id);
  }
  return je;
}

const log = (user, je, action, summary) =>
  audit(user.id, action, { objectType: 'journal', objectId: je.id, entityId: je.entity_id, periodId: je.period_id, summary: `${je.number}: ${summary}` });

r.get('/', (req, res) => {
  const { period_id, entity_id, status } = req.query;
  if (!period_id) throw badRequest('period_id is required');
  assertPeriod(req.user, period_id);
  let rows = all(`${JE_SQL} WHERE j.period_id = ? ORDER BY j.number DESC`, period_id);
  rows = scopeRows(req.user, rows).filter((j) => (!entity_id || j.entity_id === Number(entity_id)) && (!status || j.status === status));
  res.json(rows);
});

r.get('/export.csv', (req, res) => {
  const { period_id } = req.query;
  assertPeriod(req.user, period_id);
  const p = getPeriod(period_id);
  const rows = scopeRows(
    req.user,
    all(
      `SELECT j.number, j.je_date, e.code AS entity, j.entity_id, j.period_id, j.type, j.description, a.number AS account, a.name AS account_name,
              l.debit, l.credit, l.memo, j.posted_at
       FROM journal_entries j JOIN journal_lines l ON l.je_id = j.id JOIN accounts a ON a.id = l.account_id JOIN entities e ON e.id = j.entity_id
       WHERE j.period_id = ? AND j.status = 'posted' ORDER BY j.number, l.id`,
      p.id,
    ),
  );
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="posted-journals-${p.year}-${String(p.month).padStart(2, '0')}.csv"`);
  res.send(toCsv(rows, ['number', 'je_date', 'entity', 'type', 'description', 'account', 'account_name', 'debit', 'credit', 'memo', 'posted_at']));
});

r.get('/:id', (req, res) => {
  const je = getJe(req.params.id, req.user);
  je.lines = all(
    `SELECT l.*, a.number AS account_number, a.name AS account_name FROM journal_lines l JOIN accounts a ON a.id = l.account_id
     WHERE je_id = ? ORDER BY l.id`,
    je.id,
  );
  je.history = all(
    `SELECT l.id, l.ts, l.action, l.summary, l.hash, u.name AS actor_name FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
     WHERE l.object_type = 'journal' AND l.object_id = ? ORDER BY l.id DESC`,
    je.id,
  );
  je.reversal = one('SELECT id, number, status FROM journal_entries WHERE reversal_of = ?', je.id) || null;
  res.json(je);
});

function readBody(body) {
  const { entity_id, period_id, type = 'standard', description, je_date, auto_reverse = false, lines = [] } = body || {};
  if (!entity_id || !period_id) throw badRequest('Entity and period are required');
  if (!TYPES.includes(type)) throw badRequest('Invalid journal type');
  if (!String(description || '').trim()) throw badRequest('Description is required');
  if (!isValidDate(je_date)) throw badRequest('Enter a valid date');
  return { entity_id: Number(entity_id), period_id: Number(period_id), type, description: String(description).trim(), je_date, auto_reverse: !!auto_reverse, lines };
}

function writeLines(jeId, lines) {
  run('DELETE FROM journal_lines WHERE je_id = ?', jeId);
  for (const l of lines) {
    run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,?,?,?)', jeId, l.account_id, r2(l.debit || 0), r2(l.credit || 0), l.memo || null);
  }
}

function checkDateInPeriod(v) {
  const p = assertPeriodOpen(v.period_id);
  if (v.je_date < p.start_date || v.je_date > p.end_date) throw badRequest(`Date must fall within ${p.label}`);
  return p;
}

r.post('/', requireCap('prepare'), (req, res) => {
  const v = readBody(req.body);
  assertEntity(req.user, v.entity_id);
  checkDateInPeriod(v);
  const { debit } = validateLines(v.entity_id, v.lines, { requireBalanced: false });
  const id = tx(() => {
    const number = nextJeNumber(v.period_id);
    const { id } = run(
      `INSERT INTO journal_entries (entity_id, period_id, number, type, description, je_date, auto_reverse, total, preparer_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      v.entity_id, v.period_id, number, v.type, v.description, v.je_date, v.auto_reverse, debit, req.user.id,
    );
    writeLines(id, v.lines);
    log(req.user, { id, number, entity_id: v.entity_id, period_id: v.period_id }, 'journal.created', `Draft created: ${v.description}`);
    return id;
  });
  res.status(201).json(getJe(id));
});

r.put('/:id', requireCap('prepare'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  if (!['draft', 'rejected'].includes(je.status)) throw conflict(`A ${je.status} entry cannot be edited`);
  if (je.preparer_id !== req.user.id) throw forbidden('Only the preparer can edit this entry');
  const v = readBody({ ...req.body, entity_id: je.entity_id, period_id: je.period_id });
  checkDateInPeriod(v);
  const { debit } = validateLines(je.entity_id, v.lines, { requireBalanced: false });
  tx(() => {
    run(
      "UPDATE journal_entries SET type = ?, description = ?, je_date = ?, auto_reverse = ?, total = ?, status = 'draft', rejected_by = NULL, rejected_reason = NULL WHERE id = ?",
      v.type, v.description, v.je_date, v.auto_reverse, debit, je.id,
    );
    writeLines(je.id, v.lines);
    log(req.user, je, 'journal.updated', 'Draft updated');
  });
  res.json(getJe(je.id));
});

r.delete('/:id', requireCap('prepare'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  if (je.status !== 'draft') throw conflict('Only drafts can be deleted');
  if (je.preparer_id !== req.user.id) throw forbidden('Only the preparer can delete this draft');
  assertPeriodOpen(je.period_id);
  tx(() => {
    run('DELETE FROM journal_entries WHERE id = ?', je.id);
    log(req.user, je, 'journal.deleted', 'Draft deleted');
  });
  res.json({ ok: true });
});

r.post('/:id/submit', requireCap('prepare'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  assertPeriodOpen(je.period_id);
  if (!['draft', 'rejected'].includes(je.status)) throw conflict(`A ${je.status} entry cannot be submitted`);
  if (je.preparer_id !== req.user.id) throw forbidden('Only the preparer can submit this entry');
  const lines = all('SELECT * FROM journal_lines WHERE je_id = ?', je.id);
  const { debit } = validateLines(je.entity_id, lines, { requireBalanced: true });
  const review = needsReview(je.type, debit);
  run(
    "UPDATE journal_entries SET status = 'submitted', total = ?, requires_review = ?, submitted_at = ?, reviewer_id = NULL, reviewed_at = NULL, rejected_by = NULL, rejected_reason = NULL WHERE id = ?",
    debit, review, nowIso(), je.id,
  );
  log(req.user, je, 'journal.submitted', `Submitted (${debit.toFixed(2)}); ${review ? 'review and approval required' : 'approval required'}`);
  res.json(getJe(je.id));
});

r.post('/:id/review', requireCap('review'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  assertPeriodOpen(je.period_id);
  if (je.status !== 'submitted' || !je.requires_review) throw conflict('This entry is not awaiting review');
  assertSoD(req.user, [je.preparer_id], 'review');
  run("UPDATE journal_entries SET status = 'reviewed', reviewer_id = ?, reviewed_at = ? WHERE id = ?", req.user.id, nowIso(), je.id);
  log(req.user, je, 'journal.reviewed', 'Reviewed');
  res.json(getJe(je.id));
});

r.post('/:id/approve', requireCap('approve'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  assertPeriodOpen(je.period_id);
  const ready = je.status === 'reviewed' || (je.status === 'submitted' && !je.requires_review);
  if (!ready) throw conflict(je.status === 'submitted' ? 'This entry needs a review before approval' : 'This entry is not awaiting approval');
  assertSoD(req.user, [je.preparer_id, je.reviewer_id], 'approve');
  run("UPDATE journal_entries SET status = 'approved', approver_id = ?, approved_at = ? WHERE id = ?", req.user.id, nowIso(), je.id);
  log(req.user, je, 'journal.approved', 'Approved');
  res.json(getJe(je.id));
});

r.post('/:id/reject', requireCap('review'), (req, res) => {
  const je = getJe(req.params.id, req.user);
  assertPeriodOpen(je.period_id);
  if (!['submitted', 'reviewed'].includes(je.status)) throw conflict('This entry is not awaiting review or approval');
  assertSoD(req.user, [je.preparer_id], 'reject');
  const reason = String(req.body?.reason || '').trim();
  if (!reason) throw badRequest('Give a reason so the preparer knows what to fix');
  run("UPDATE journal_entries SET status = 'rejected', rejected_by = ?, rejected_reason = ?, reviewer_id = NULL, reviewed_at = NULL WHERE id = ?", req.user.id, reason, je.id);
  log(req.user, je, 'journal.rejected', `Rejected: ${reason}`);
  res.json(getJe(je.id));
});

r.post('/:id/post', (req, res) => {
  if (!hasCap(req.user, 'approve') && !hasCap(req.user, 'manage_close')) throw forbidden('Your role cannot post journals');
  const je = getJe(req.params.id, req.user);
  assertPeriodOpen(je.period_id);
  if (je.status !== 'approved') throw conflict('Only approved entries can be posted');
  const result = tx(() => {
    run("UPDATE journal_entries SET status = 'posted', posted_by = ?, posted_at = ? WHERE id = ?", req.user.id, nowIso(), je.id);
    log(req.user, je, 'journal.posted', 'Posted to ledger');
    applyPostingToRecons(je, req.user.id);
    let reversalId = null;
    if (je.auto_reverse) {
      const p = getPeriod(je.period_id);
      const next = one('SELECT * FROM periods WHERE (year * 12 + month) = ?', p.year * 12 + p.month + 1);
      if (next) reversalId = createReversal(je, next, req.user.id);
    }
    return { reversalId };
  });
  res.json({ ...getJe(je.id), ...result });
});

export default r;
