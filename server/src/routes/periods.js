import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, assertPeriod, canSeePeriod } from '../auth.js';
import { audit } from '../audit.js';
import { generateCloseTasks, generateReconciliations } from '../closeService.js';
import { createPendingReversals } from '../journalService.js';
import {
  notFound, conflict, badRequest, forbidden, nowIso, todayIso, businessDaysBetween, monthBounds, periodLabel,
} from '../util.js';

const r = Router();

export function getPeriod(id) {
  const p = one('SELECT * FROM periods WHERE id = ?', id);
  if (!p) throw notFound('Period not found');
  return p;
}

export function assertPeriodOpen(id) {
  const p = getPeriod(id);
  if (p.status === 'locked') throw conflict(`${p.label} is locked. Request a reopen to make changes.`);
  return p;
}

export function lockBlockers(periodId) {
  const c = (sql) => one(sql, periodId).c;
  const blockers = [];
  const open = c("SELECT COUNT(*) AS c FROM close_tasks WHERE period_id = ? AND status != 'done'");
  const unsigned = c("SELECT COUNT(*) AS c FROM close_tasks WHERE period_id = ? AND status = 'done' AND signed_off_by IS NULL");
  const recons = c("SELECT COUNT(*) AS c FROM reconciliations WHERE period_id = ? AND status != 'certified'");
  const jes = c("SELECT COUNT(*) AS c FROM journal_entries WHERE period_id = ? AND status IN ('submitted','reviewed','approved')");
  if (open) blockers.push(`${open} close task(s) not complete`);
  if (unsigned) blockers.push(`${unsigned} completed task(s) awaiting sign-off`);
  if (recons) blockers.push(`${recons} reconciliation(s) not certified`);
  if (jes) blockers.push(`${jes} journal(s) awaiting approval or posting`);
  return blockers;
}

r.get('/', (req, res) => {
  res.json(all('SELECT * FROM periods ORDER BY year DESC, month DESC').filter((p) => canSeePeriod(req.user, p.id)));
});

r.get('/:id', (req, res) => {
  assertPeriod(req.user, req.params.id);
  const p = getPeriod(req.params.id);
  const requests = all(
    `SELECT rr.*, u.name AS requested_by_name, d.name AS decided_by_name FROM reopen_requests rr
     JOIN users u ON u.id = rr.requested_by LEFT JOIN users d ON d.id = rr.decided_by
     WHERE rr.period_id = ? ORDER BY rr.id DESC`,
    p.id,
  );
  res.json({ ...p, blockers: p.status === 'open' ? lockBlockers(p.id) : [], reopenRequests: requests });
});

/** Opens the next calendar period: generates close tasks, reconciliations and pending auto-reversals. */
r.post('/', requireCap('manage_close'), (req, res) => {
  const result = tx(() => {
    const last = one('SELECT * FROM periods ORDER BY year DESC, month DESC LIMIT 1');
    if (!last) throw badRequest('No periods exist yet');
    const year = last.month === 12 ? last.year + 1 : last.year;
    const month = last.month === 12 ? 1 : last.month + 1;
    const { start_date, end_date } = monthBounds(year, month);
    const label = periodLabel(year, month);
    const { id } = run(
      'INSERT INTO periods (label, year, month, start_date, end_date) VALUES (?,?,?,?,?)',
      label, year, month, start_date, end_date,
    );
    const period = getPeriod(id);
    const tasks = generateCloseTasks(id);
    const recons = generateReconciliations(id);
    const reversals = createPendingReversals(period, req.user.id);
    audit(req.user.id, 'period.created', {
      objectType: 'period', objectId: id, periodId: id,
      summary: `Opened ${label}: ${tasks} close tasks, ${recons} reconciliations, ${reversals} auto-reversals`,
    });
    return { ...period, tasks, recons, reversals };
  });
  res.status(201).json(result);
});

r.post('/:id/lock', requireCap('lock'), (req, res) => {
  const p = getPeriod(req.params.id);
  if (p.status === 'locked') throw conflict('Period is already locked');
  const blockers = lockBlockers(p.id);
  if (blockers.length) throw conflict('The period cannot be locked yet', { blockers });
  const days = Math.max(1, businessDaysBetween(p.end_date, todayIso()));
  run("UPDATE periods SET status = 'locked', locked_by = ?, locked_at = ?, days_to_close = ? WHERE id = ?", req.user.id, nowIso(), days, p.id);
  audit(req.user.id, 'period.locked', { objectType: 'period', objectId: p.id, periodId: p.id, summary: `${p.label} certified and locked (${days} days to close)` });
  res.json(getPeriod(p.id));
});

r.post('/:id/reopen-requests', requireCap('manage_close'), (req, res) => {
  const p = getPeriod(req.params.id);
  if (p.status !== 'locked') throw conflict('Only locked periods can be reopened');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 10) throw badRequest('Give a reason of at least 10 characters');
  if (one("SELECT id FROM reopen_requests WHERE period_id = ? AND status = 'pending'", p.id)) {
    throw conflict('A reopen request is already pending');
  }
  const { id } = run('INSERT INTO reopen_requests (period_id, requested_by, reason) VALUES (?,?,?)', p.id, req.user.id, reason);
  audit(req.user.id, 'period.reopen_requested', { objectType: 'period', objectId: p.id, periodId: p.id, summary: `Reopen of ${p.label} requested: ${reason}` });
  res.status(201).json({ id });
});

r.post('/reopen-requests/:rid/decide', requireCap('lock'), (req, res) => {
  const rr = one('SELECT * FROM reopen_requests WHERE id = ?', req.params.rid);
  if (!rr) throw notFound();
  if (rr.status !== 'pending') throw conflict('This request has already been decided');
  if (rr.requested_by === req.user.id) throw forbidden('Segregation of duties: you cannot approve your own reopen request');
  const approve = !!req.body?.approve;
  const p = getPeriod(rr.period_id);
  tx(() => {
    run('UPDATE reopen_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', approve ? 'approved' : 'denied', req.user.id, nowIso(), rr.id);
    if (approve) run("UPDATE periods SET status = 'open', locked_by = NULL, locked_at = NULL WHERE id = ?", p.id);
    audit(req.user.id, approve ? 'period.reopened' : 'period.reopen_denied', {
      objectType: 'period', objectId: p.id, periodId: p.id,
      summary: `Reopen of ${p.label} ${approve ? 'approved; period is open' : 'denied'}`,
    });
  });
  res.json(getPeriod(p.id));
});

export default r;
