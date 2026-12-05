import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, assertEntity, assertPeriod, assertSoD, scopeRows } from '../auth.js';
import { audit } from '../audit.js';
import { assertPeriodOpen } from './periods.js';
import { notFound, badRequest, conflict, r2, nowIso, todayIso, daysBetween, parseCsv, parseAmount, isValidDate } from '../util.js';

const r = Router();

const RECON_SQL = `
  SELECT r.*, a.number, a.name AS account_name, a.type AS account_type, a.risk, a.frequency, a.materiality,
         a.tolerance, a.is_bank, a.owner_id, a.entity_id, e.code AS entity_code, e.currency,
         p.label AS period_label, p.end_date, p.status AS period_status,
         o.name AS owner_name, pr.name AS preparer_name, rv.name AS reviewer_name, ap.name AS approver_name,
         COALESCE((SELECT SUM(amount) FROM recon_items i WHERE i.recon_id = r.id), 0) AS items_total,
         (SELECT COUNT(*) FROM recon_items i WHERE i.recon_id = r.id) AS item_count,
         (SELECT COUNT(*) FROM attachments t WHERE t.owner_type = 'recon' AND t.owner_id = r.id) AS attachment_count
  FROM reconciliations r
  JOIN accounts a ON a.id = r.account_id
  JOIN entities e ON e.id = a.entity_id
  JOIN periods p ON p.id = r.period_id
  LEFT JOIN users o ON o.id = a.owner_id
  LEFT JOIN users pr ON pr.id = r.preparer_id
  LEFT JOIN users rv ON rv.id = r.reviewer_id
  LEFT JOIN users ap ON ap.id = r.approver_id`;

const EDITABLE = ['not_started', 'in_progress', 'rejected'];

export function enrichRecon(x, today = todayIso()) {
  x.variance = r2(x.gl_balance - x.source_balance);
  x.items_total = r2(x.items_total);
  x.unexplained = r2(x.variance - x.items_total);
  x.within_tolerance = Math.abs(x.unexplained) <= x.tolerance;
  x.needs_second_look = Math.abs(x.variance) >= x.materiality;
  x.aging_days = x.status === 'certified' ? 0 : Math.max(0, daysBetween(x.end_date, today));
  return x;
}

export function loadRecons(user, periodId, entityId) {
  const rows = all(`${RECON_SQL} WHERE r.period_id = ? ORDER BY a.entity_id, a.number`, periodId).map((x) => enrichRecon(x));
  return scopeRows(user, rows).filter((x) => !entityId || x.entity_id === Number(entityId));
}

function getRecon(id, user) {
  const x = one(`${RECON_SQL} WHERE r.id = ?`, id);
  if (!x) throw notFound('Reconciliation not found');
  if (user) {
    assertEntity(user, x.entity_id);
    assertPeriod(user, x.period_id);
  }
  return enrichRecon(x);
}

function assertEditable(x) {
  assertPeriodOpen(x.period_id);
  if (!EDITABLE.includes(x.status)) throw conflict(`Reconciliation is ${x.status}; it can no longer be edited`);
}

const touch = (x) => {
  if (x.status === 'not_started') run("UPDATE reconciliations SET status = 'in_progress' WHERE id = ?", x.id);
};

const log = (user, x, action, summary, details) =>
  audit(user.id, action, { objectType: 'recon', objectId: x.id, entityId: x.entity_id, periodId: x.period_id, summary: `${x.number} ${x.account_name}: ${summary}`, details });

r.get('/', (req, res) => {
  const { period_id, entity_id } = req.query;
  if (!period_id) throw badRequest('period_id is required');
  assertPeriod(req.user, period_id);
  res.json(loadRecons(req.user, period_id, entity_id));
});

r.get('/:id', (req, res) => {
  const x = getRecon(req.params.id, req.user);
  x.items = all(
    'SELECT i.*, u.name AS created_by_name FROM recon_items i LEFT JOIN users u ON u.id = i.created_by WHERE recon_id = ? ORDER BY i.id',
    x.id,
  );
  x.history = all(
    `SELECT l.id, l.ts, l.action, l.summary, l.hash, u.name AS actor_name FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
     WHERE l.object_type = 'recon' AND l.object_id = ? ORDER BY l.id DESC`,
    x.id,
  );
  if (x.is_bank) {
    const c = one(
      `SELECT COUNT(*) AS total, SUM(match_group_id IS NULL) AS unmatched FROM transactions WHERE account_id = ? AND period_id = ?`,
      x.account_id, x.period_id,
    );
    x.matching = { total: c.total || 0, unmatched: c.unmatched || 0 };
  }
  res.json(x);
});

r.put('/:id/balances', requireCap('prepare'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertEditable(x);
  const gl = parseAmount(req.body?.gl_balance);
  const src = parseAmount(req.body?.source_balance);
  if (!Number.isFinite(gl) || !Number.isFinite(src)) throw badRequest('Enter valid GL and source balances');
  run('UPDATE reconciliations SET gl_balance = ?, source_balance = ? WHERE id = ?', r2(gl), r2(src), x.id);
  touch(x);
  log(req.user, x, 'recon.balances', `Balances set: GL ${r2(gl).toFixed(2)}, source ${r2(src).toFixed(2)}`, { before: { gl: x.gl_balance, source: x.source_balance } });
  res.json(getRecon(x.id));
});

r.post('/:id/items', requireCap('prepare'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertEditable(x);
  const { description, type = 'timing', item_date } = req.body || {};
  const amount = parseAmount(req.body?.amount);
  if (!String(description || '').trim()) throw badRequest('Description is required');
  if (!Number.isFinite(amount) || amount === 0) throw badRequest('Enter a non-zero amount');
  if (!['timing', 'adjustment', 'exception'].includes(type)) throw badRequest('Invalid item type');
  if (item_date && !isValidDate(item_date)) throw badRequest('Invalid date');
  const { id } = run(
    'INSERT INTO recon_items (recon_id, description, amount, type, item_date, created_by) VALUES (?,?,?,?,?,?)',
    x.id, String(description).trim(), r2(amount), type, item_date || null, req.user.id,
  );
  touch(x);
  log(req.user, x, 'recon.item_added', `Added ${type} item "${description}" ${r2(amount).toFixed(2)}`);
  res.status(201).json({ id });
});

r.delete('/:id/items/:itemId', requireCap('prepare'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertEditable(x);
  const item = one('SELECT * FROM recon_items WHERE id = ? AND recon_id = ?', req.params.itemId, x.id);
  if (!item) throw notFound('Item not found');
  run('DELETE FROM recon_items WHERE id = ?', item.id);
  log(req.user, x, 'recon.item_removed', `Removed item "${item.description}" ${item.amount.toFixed(2)}`);
  res.json({ ok: true });
});

r.post('/:id/prepare', requireCap('prepare'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertEditable(x);
  const explanation = String(req.body?.explanation ?? x.explanation ?? '').trim();
  if (!x.within_tolerance) {
    throw conflict(`Unexplained difference of ${x.unexplained.toFixed(2)} exceeds tolerance of ${x.tolerance.toFixed(2)}. Add reconciling items first.`);
  }
  if (x.needs_second_look && !explanation) throw badRequest('Variance is above materiality; add an explanation before submitting');
  run(
    `UPDATE reconciliations SET status = 'prepared', explanation = ?, preparer_id = ?, prepared_at = ?,
       reviewer_id = NULL, reviewed_at = NULL, approver_id = NULL, approved_at = NULL WHERE id = ?`,
    explanation || null, req.user.id, nowIso(), x.id,
  );
  log(req.user, x, 'recon.prepared', 'Prepared and submitted for review');
  res.json(getRecon(x.id));
});

r.post('/:id/review', requireCap('review'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertPeriodOpen(x.period_id);
  if (x.status !== 'prepared') throw conflict('Only prepared reconciliations can be reviewed');
  assertSoD(req.user, [x.preparer_id], 'review');
  run("UPDATE reconciliations SET status = 'reviewed', reviewer_id = ?, reviewed_at = ? WHERE id = ?", req.user.id, nowIso(), x.id);
  log(req.user, x, 'recon.reviewed', 'Reviewed');
  res.json(getRecon(x.id));
});

r.post('/:id/approve', requireCap('approve'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertPeriodOpen(x.period_id);
  if (x.status !== 'reviewed') throw conflict('Only reviewed reconciliations can be certified');
  assertSoD(req.user, [x.preparer_id, x.reviewer_id], 'approve');
  if (!x.within_tolerance) throw conflict('Balance no longer reconciles within tolerance');
  run("UPDATE reconciliations SET status = 'certified', approver_id = ?, approved_at = ? WHERE id = ?", req.user.id, nowIso(), x.id);
  log(req.user, x, 'recon.certified', 'Approved and certified');
  res.json(getRecon(x.id));
});

r.post('/:id/reject', requireCap('review'), (req, res) => {
  const x = getRecon(req.params.id, req.user);
  assertPeriodOpen(x.period_id);
  if (!['prepared', 'reviewed'].includes(x.status)) throw conflict('Only submitted reconciliations can be sent back');
  assertSoD(req.user, [x.preparer_id], 'reject');
  const reason = String(req.body?.reason || '').trim();
  if (!reason) throw badRequest('Give a reason so the preparer knows what to fix');
  tx(() => {
    run("UPDATE reconciliations SET status = 'rejected', reviewer_id = NULL, reviewed_at = NULL WHERE id = ?", x.id);
    run("INSERT INTO comments (owner_type, owner_id, user_id, body) VALUES ('recon', ?, ?, ?)", x.id, req.user.id, `Sent back: ${reason}`);
    log(req.user, x, 'recon.rejected', `Sent back to preparer: ${reason}`);
  });
  res.json(getRecon(x.id));
});

/** CSV columns: entity, account, gl_balance, source_balance */
r.post('/import', requireCap('prepare'), (req, res) => {
  const { period_id, csv } = req.body || {};
  const p = assertPeriodOpen(period_id);
  const rows = parseCsv(csv || '');
  if (!rows.length) throw badRequest('The file has no data rows');
  const required = ['entity', 'account', 'gl_balance', 'source_balance'];
  const missing = required.filter((h) => !(h in rows[0]));
  if (missing.length) throw badRequest(`Missing column(s): ${missing.join(', ')}`);
  const result = { updated: 0, created: 0, skipped: [] };
  tx(() => {
    rows.forEach((row, i) => {
      const line = i + 2;
      const acct = one(
        'SELECT a.* FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE lower(e.code) = lower(?) AND a.number = ?',
        row.entity, row.account,
      );
      if (!acct) return result.skipped.push(`Row ${line}: unknown account ${row.entity}/${row.account}`);
      if (req.user.entityIds && !req.user.entityIds.includes(acct.entity_id)) return result.skipped.push(`Row ${line}: no access to ${row.entity}`);
      const gl = parseAmount(row.gl_balance);
      const src = parseAmount(row.source_balance);
      if (!Number.isFinite(gl) || !Number.isFinite(src)) return result.skipped.push(`Row ${line}: invalid amount`);
      let rec = one('SELECT * FROM reconciliations WHERE account_id = ? AND period_id = ?', acct.id, p.id);
      if (!rec) {
        rec = { id: run('INSERT INTO reconciliations (account_id, period_id) VALUES (?,?)', acct.id, p.id).id, status: 'not_started' };
        result.created++;
      }
      if (!EDITABLE.includes(rec.status)) return result.skipped.push(`Row ${line}: ${row.account} is ${rec.status}`);
      run(
        "UPDATE reconciliations SET gl_balance = ?, source_balance = ?, status = CASE status WHEN 'not_started' THEN 'in_progress' ELSE status END WHERE id = ?",
        r2(gl), r2(src), rec.id,
      );
      result.updated++;
    });
    audit(req.user.id, 'recon.import', {
      objectType: 'period', objectId: p.id, periodId: p.id,
      summary: `Imported balances for ${p.label}: ${result.updated} updated, ${result.skipped.length} skipped`,
    });
  });
  res.json(result);
});

export default r;
