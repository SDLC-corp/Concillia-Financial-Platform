import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, hasCap, assertEntity, assertPeriod, scopeRows } from '../auth.js';
import { audit } from '../audit.js';
import { runAutoMatch, classifyUnmatched, computeProof } from '../matchEngine.js';
import { assertPeriodOpen, getPeriod } from './periods.js';
import { notFound, badRequest, conflict, forbidden, r2, nowIso, parseCsv, parseAmount, isValidDate } from '../util.js';

const r = Router();

function getBankAccount(id, user) {
  const a = one('SELECT a.*, e.code AS entity_code, e.currency FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE a.id = ?', id);
  if (!a) throw notFound('Account not found');
  if (!a.is_bank) throw badRequest('Matching is available for bank and cash accounts');
  assertEntity(user, a.entity_id);
  return a;
}

const getRule = (accountId) =>
  one('SELECT * FROM match_rules WHERE account_id = ?', accountId) || { account_id: accountId, amount_tol: 0, date_tol_days: 3 };

function workspace(account, period) {
  const txns = all('SELECT * FROM transactions WHERE account_id = ? AND period_id = ? ORDER BY txn_date, id', account.id, period.id);
  const groups = all(
    `SELECT g.*, u.name AS confirmed_by_name FROM match_groups g LEFT JOIN users u ON u.id = g.confirmed_by
     WHERE account_id = ? AND period_id = ? AND status != 'unmatched' ORDER BY g.id`,
    account.id, period.id,
  ).map((g) => ({ ...g, reasons: JSON.parse(g.reasons) }));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  for (const t of txns) {
    t.state = t.match_group_id ? groupById.get(t.match_group_id)?.status || 'auto' : classifyUnmatched(t, period.end_date);
  }
  const bank = txns.filter((t) => t.source === 'bank');
  const gl = txns.filter((t) => t.source === 'gl');
  for (const g of groups) {
    const b = bank.filter((t) => t.match_group_id === g.id);
    const l = gl.filter((t) => t.match_group_id === g.id);
    g.bankIds = b.map((t) => t.id);
    g.glIds = l.map((t) => t.id);
    g.difference = r2(b.reduce((s, t) => s + t.amount, 0) - l.reduce((s, t) => s + t.amount, 0));
  }
  const recon = one('SELECT * FROM reconciliations WHERE account_id = ? AND period_id = ?', account.id, period.id);
  const proof = computeProof({
    bankBalance: recon?.source_balance ?? 0,
    bookBalance: recon?.gl_balance ?? 0,
    bankTxns: bank,
    glTxns: gl,
    groups,
  });
  const count = (state) => txns.filter((t) => t.state === state).length;
  return {
    account,
    period,
    rule: getRule(account.id),
    recon,
    bank,
    gl,
    groups,
    proof,
    summary: {
      total: txns.length,
      auto: count('auto'),
      review: count('review'),
      confirmed: count('confirmed'),
      exception: count('exception'),
      timing: count('timing'),
      groupsToReview: groups.filter((g) => g.status === 'review').length,
    },
  };
}

r.get('/accounts', (req, res) => {
  const { period_id } = req.query;
  if (!period_id) throw badRequest('period_id is required');
  assertPeriod(req.user, period_id);
  const rows = all(
    `SELECT a.id, a.number, a.name, a.entity_id, e.code AS entity_code, e.currency,
       (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id AND t.period_id = ?) AS txn_count,
       (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id AND t.period_id = ? AND t.match_group_id IS NULL) AS unmatched,
       (SELECT COUNT(*) FROM match_groups g WHERE g.account_id = a.id AND g.period_id = ? AND g.status = 'review') AS to_review
     FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE a.is_bank = 1 AND a.active = 1 ORDER BY a.entity_id, a.number`,
    period_id, period_id, period_id,
  );
  res.json(scopeRows(req.user, rows, 'entity_id', null));
});

r.get('/:accountId', (req, res) => {
  const account = getBankAccount(req.params.accountId, req.user);
  assertPeriod(req.user, req.query.period_id);
  res.json(workspace(account, getPeriod(req.query.period_id)));
});

const canMatch = (user) => hasCap(user, 'prepare') || hasCap(user, 'manage_close');

r.put('/:accountId/rule', (req, res) => {
  const account = getBankAccount(req.params.accountId, req.user);
  if (!hasCap(req.user, 'configure') && !hasCap(req.user, 'manage_close')) throw forbidden('Only administrators or close managers can change matching rules');
  const amountTol = Number(req.body?.amount_tol);
  const dateTol = Number(req.body?.date_tol_days ?? 3);
  if (!(amountTol >= 0 && amountTol <= 1000)) throw badRequest('Amount tolerance must be between 0 and 1,000');
  if (!(Number.isInteger(dateTol) && dateTol >= 0 && dateTol <= 15)) throw badRequest('Date tolerance must be 0–15 days');
  const before = getRule(account.id);
  run(
    `INSERT INTO match_rules (account_id, amount_tol, date_tol_days) VALUES (?,?,?)
     ON CONFLICT(account_id) DO UPDATE SET amount_tol = excluded.amount_tol, date_tol_days = excluded.date_tol_days`,
    account.id, amountTol, dateTol,
  );
  audit(req.user.id, 'matching.rule', {
    objectType: 'account', objectId: account.id, entityId: account.entity_id,
    summary: `${account.number} matching rule: amount ±${before.amount_tol} → ±${amountTol}, date ±${before.date_tol_days} → ±${dateTol} days`,
  });
  res.json(getRule(account.id));
});

r.post('/:accountId/run', (req, res) => {
  if (!canMatch(req.user)) throw forbidden('Your role cannot run matching');
  const account = getBankAccount(req.params.accountId, req.user);
  const period = assertPeriodOpen(req.body?.period_id);
  const rule = getRule(account.id);
  const result = tx(() => {
    const free = all('SELECT * FROM transactions WHERE account_id = ? AND period_id = ? AND match_group_id IS NULL', account.id, period.id);
    const groups = runAutoMatch({
      bank: free.filter((t) => t.source === 'bank'),
      gl: free.filter((t) => t.source === 'gl'),
      amountTol: rule.amount_tol,
      dateTol: rule.date_tol_days,
    });
    for (const g of groups) {
      const { id } = run(
        `INSERT INTO match_groups (account_id, period_id, status, pattern, method, confidence, reasons, created_by)
         VALUES (?,?,?,?,?,?,?,?)`,
        account.id, period.id, g.status, g.pattern, 'rule', g.confidence, JSON.stringify(g.reasons), req.user.id,
      );
      for (const tid of [...g.bankIds, ...g.glIds]) run('UPDATE transactions SET match_group_id = ? WHERE id = ?', id, tid);
    }
    const summary = {
      groups: groups.length,
      auto: groups.filter((g) => g.status === 'auto').length,
      review: groups.filter((g) => g.status === 'review').length,
      remaining: free.length - groups.reduce((s, g) => s + g.bankIds.length + g.glIds.length, 0),
    };
    audit(req.user.id, 'matching.run', {
      objectType: 'account', objectId: account.id, entityId: account.entity_id, periodId: period.id,
      summary: `${account.number} matching (±${rule.amount_tol}, ±${rule.date_tol_days}d): ${summary.auto} auto, ${summary.review} for review, ${summary.remaining} unmatched`,
    });
    return summary;
  });
  res.json(result);
});

r.post('/:accountId/manual', (req, res) => {
  if (!canMatch(req.user)) throw forbidden('Your role cannot match transactions');
  const account = getBankAccount(req.params.accountId, req.user);
  const period = assertPeriodOpen(req.body?.period_id);
  const ids = (req.body?.txn_ids || []).map(Number);
  if (ids.length < 2) throw badRequest('Select at least one bank line and one GL line');
  const txns = all(`SELECT * FROM transactions WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  if (txns.length !== ids.length || txns.some((t) => t.account_id !== account.id || t.period_id !== period.id)) throw badRequest('Invalid selection');
  if (txns.some((t) => t.match_group_id)) throw conflict('One or more lines are already matched');
  const bank = txns.filter((t) => t.source === 'bank');
  const gl = txns.filter((t) => t.source === 'gl');
  if (!bank.length || !gl.length) throw badRequest('Select at least one bank line and one GL line');
  const rule = getRule(account.id);
  const diff = r2(bank.reduce((s, t) => s + t.amount, 0) - gl.reduce((s, t) => s + t.amount, 0));
  if (Math.abs(diff) > rule.amount_tol) throw conflict(`Selected lines differ by ${diff.toFixed(2)}, more than the ±${rule.amount_tol} tolerance`);
  const pattern = bank.length === 1 && gl.length === 1 ? '1:1' : bank.length === 1 ? '1:many' : gl.length === 1 ? 'many:1' : 'many:many';
  tx(() => {
    const { id } = run(
      `INSERT INTO match_groups (account_id, period_id, status, pattern, method, confidence, reasons, created_by, confirmed_by, confirmed_at)
       VALUES (?,?,'confirmed',?,'manual',NULL,?,?,?,?)`,
      account.id, period.id, pattern, JSON.stringify([`Matched manually by ${req.user.name}`, diff ? `Difference ${diff.toFixed(2)}` : 'Amounts agree']),
      req.user.id, req.user.id, nowIso(),
    );
    for (const t of txns) run('UPDATE transactions SET match_group_id = ? WHERE id = ?', id, t.id);
    audit(req.user.id, 'matching.manual', {
      objectType: 'match_group', objectId: id, entityId: account.entity_id, periodId: period.id,
      summary: `${account.number}: manual ${pattern} match of ${txns.length} lines (diff ${diff.toFixed(2)})`,
    });
  });
  res.json({ ok: true });
});

function getGroup(id, user) {
  const g = one('SELECT * FROM match_groups WHERE id = ?', id);
  if (!g || g.status === 'unmatched') throw notFound('Match not found');
  const account = getBankAccount(g.account_id, user);
  assertPeriodOpen(g.period_id);
  return { g, account };
}

r.post('/groups/:gid/confirm', (req, res) => {
  if (!canMatch(req.user)) throw forbidden('Your role cannot confirm matches');
  const { g, account } = getGroup(req.params.gid, req.user);
  if (g.status !== 'review') throw conflict('Only matches awaiting review can be accepted');
  run("UPDATE match_groups SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ?", req.user.id, nowIso(), g.id);
  audit(req.user.id, 'matching.accepted', {
    objectType: 'match_group', objectId: g.id, entityId: account.entity_id, periodId: g.period_id,
    summary: `${account.number}: accepted suggested ${g.pattern} match (confidence ${g.confidence})`,
  });
  res.json({ ok: true });
});

r.post('/groups/:gid/unmatch', (req, res) => {
  if (!canMatch(req.user)) throw forbidden('Your role cannot unmatch transactions');
  const { g, account } = getGroup(req.params.gid, req.user);
  tx(() => {
    run('UPDATE transactions SET match_group_id = NULL WHERE match_group_id = ?', g.id);
    run("UPDATE match_groups SET status = 'unmatched' WHERE id = ?", g.id);
    audit(req.user.id, g.status === 'review' ? 'matching.rejected' : 'matching.unmatched', {
      objectType: 'match_group', objectId: g.id, entityId: account.entity_id, periodId: g.period_id,
      summary: `${account.number}: ${g.status === 'review' ? 'rejected suggested' : 'unmatched'} ${g.pattern} match`,
    });
  });
  res.json({ ok: true });
});

/** CSV columns: date, amount, reference, counterparty, description */
r.post('/:accountId/import', (req, res) => {
  if (!canMatch(req.user)) throw forbidden('Your role cannot import transactions');
  const account = getBankAccount(req.params.accountId, req.user);
  const period = assertPeriodOpen(req.body?.period_id);
  const source = req.body?.source;
  if (!['bank', 'gl'].includes(source)) throw badRequest('Source must be bank or gl');
  const rows = parseCsv(req.body?.csv || '');
  if (!rows.length) throw badRequest('The file has no data rows');
  for (const h of ['date', 'amount']) if (!(h in rows[0])) throw badRequest(`Missing column: ${h}`);
  const errors = [];
  rows.forEach((row, i) => {
    if (!isValidDate(row.date)) errors.push(`Row ${i + 2}: date must be YYYY-MM-DD`);
    else if (row.date < period.start_date || row.date > period.end_date) errors.push(`Row ${i + 2}: date outside ${period.label}`);
    if (!Number.isFinite(parseAmount(row.amount))) errors.push(`Row ${i + 2}: invalid amount`);
  });
  if (errors.length) throw badRequest('Fix the file and try again', { errors: errors.slice(0, 20) });
  tx(() => {
    for (const row of rows) {
      run(
        'INSERT INTO transactions (account_id, period_id, source, txn_date, amount, reference, counterparty, description) VALUES (?,?,?,?,?,?,?,?)',
        account.id, period.id, source, row.date, r2(parseAmount(row.amount)), row.reference || null, row.counterparty || null, row.description || null,
      );
    }
    audit(req.user.id, 'matching.import', {
      objectType: 'account', objectId: account.id, entityId: account.entity_id, periodId: period.id,
      summary: `${account.number}: imported ${rows.length} ${source === 'bank' ? 'bank statement' : 'GL'} lines`,
    });
  });
  res.json({ imported: rows.length });
});

/**
 * Writes the unmatched lines and tolerance differences into the account's reconciliation as reconciling items.
 * Replaces items previously generated from matching. Item amounts explain (GL − source).
 */
r.post('/:accountId/push-items', requireCap('prepare'), (req, res) => {
  const account = getBankAccount(req.params.accountId, req.user);
  const period = assertPeriodOpen(req.body?.period_id);
  const ws = workspace(account, period);
  if (!ws.recon) throw notFound('No reconciliation exists for this account and period');
  if (!['not_started', 'in_progress', 'rejected'].includes(ws.recon.status)) throw conflict(`Reconciliation is ${ws.recon.status}`);
  const items = [];
  for (const t of ws.gl.filter((t) => !t.match_group_id)) {
    const label = t.amount > 0 ? 'Deposit in transit' : 'Outstanding payment';
    items.push({ description: `${label}: ${t.description || t.reference || ''}`.trim(), amount: t.amount, type: t.state === 'timing' ? 'timing' : 'exception', date: t.txn_date });
  }
  for (const t of ws.bank.filter((t) => !t.match_group_id)) {
    items.push({ description: `Not yet booked: ${t.description || t.reference || 'bank item'}`, amount: -t.amount, type: 'adjustment', date: t.txn_date });
  }
  for (const g of ws.groups.filter((g) => g.difference !== 0)) {
    const ref = ws.bank.find((t) => t.match_group_id === g.id)?.reference || `match ${g.id}`;
    items.push({ description: `Tolerance difference on ${ref}`, amount: -g.difference, type: 'adjustment', date: null });
  }
  tx(() => {
    run("DELETE FROM recon_items WHERE recon_id = ? AND origin = 'matching'", ws.recon.id);
    for (const it of items) {
      run(
        "INSERT INTO recon_items (recon_id, description, amount, type, item_date, origin, created_by) VALUES (?,?,?,?,?,'matching',?)",
        ws.recon.id, it.description, r2(it.amount), it.type, it.date, req.user.id,
      );
    }
    run("UPDATE reconciliations SET status = 'in_progress' WHERE id = ? AND status = 'not_started'", ws.recon.id);
    audit(req.user.id, 'recon.items_from_matching', {
      objectType: 'recon', objectId: ws.recon.id, entityId: account.entity_id, periodId: period.id,
      summary: `${account.number} ${account.name}: ${items.length} reconciling items generated from matching`,
    });
  });
  res.json({ items: items.length, recon_id: ws.recon.id });
});

export default r;
