import { Router } from 'express';
import { all } from '../db.js';
import { assertPeriod, hasCap, scopeRows } from '../auth.js';
import { loadTasks } from './close.js';
import { loadRecons } from './recons.js';
import { getPeriod, lockBlockers } from './periods.js';
import { badRequest, r2 } from '../util.js';

const r = Router();

r.get('/', (req, res) => {
  const { period_id, entity_id } = req.query;
  if (!period_id) throw badRequest('period_id is required');
  const u = req.user;
  assertPeriod(u, period_id);
  const period = getPeriod(period_id);

  const tasks = loadTasks(u, period_id, entity_id);
  const recons = loadRecons(u, period_id, entity_id);
  const jes = scopeRows(u, all('SELECT j.*, e.code AS entity_code FROM journal_entries j JOIN entities e ON e.id = j.entity_id WHERE period_id = ?', period_id))
    .filter((j) => !entity_id || j.entity_id === Number(entity_id));
  const txns = scopeRows(
    u,
    all(
      `SELECT t.match_group_id, t.source, a.entity_id, g.status AS group_status FROM transactions t
       JOIN accounts a ON a.id = t.account_id LEFT JOIN match_groups g ON g.id = t.match_group_id WHERE t.period_id = ?`,
      period_id,
    ),
    'entity_id',
    null,
  ).filter((t) => !entity_id || t.entity_id === Number(entity_id));

  // per-entity progress
  const entityMap = new Map();
  for (const t of tasks) {
    const e = entityMap.get(t.entity_id) || { entity_id: t.entity_id, code: t.entity_code, name: t.entity_name, total: 0, done: 0, overdue: 0 };
    e.total++;
    if (t.status === 'done') e.done++;
    if (t.overdue) e.overdue++;
    entityMap.set(t.entity_id, e);
  }

  const reconStatus = {};
  for (const x of recons) reconStatus[x.status] = (reconStatus[x.status] || 0) + 1;

  const trend = all('SELECT label, days_to_close FROM periods WHERE days_to_close IS NOT NULL ORDER BY year DESC, month DESC LIMIT 6').reverse();

  const myTasks = tasks.filter((t) => t.owner_id === u.id && t.status !== 'done');
  const toReviewRecons = hasCap(u, 'review') ? recons.filter((x) => x.status === 'prepared' && x.preparer_id !== u.id) : [];
  const toApproveRecons = hasCap(u, 'approve') ? recons.filter((x) => x.status === 'reviewed' && x.preparer_id !== u.id && x.reviewer_id !== u.id) : [];
  const myRecons = recons.filter((x) => x.owner_id === u.id && ['not_started', 'in_progress', 'rejected'].includes(x.status));
  const jeToReview = hasCap(u, 'review') ? jes.filter((j) => j.status === 'submitted' && j.requires_review && j.preparer_id !== u.id) : [];
  const jeToApprove = hasCap(u, 'approve')
    ? jes.filter((j) => (j.status === 'reviewed' || (j.status === 'submitted' && !j.requires_review)) && j.preparer_id !== u.id && j.reviewer_id !== u.id)
    : [];
  const myRejected = jes.filter((j) => j.preparer_id === u.id && j.status === 'rejected');

  res.json({
    period: { ...period, blockers: period.status === 'open' ? lockBlockers(period.id) : [] },
    tasks: {
      total: tasks.length,
      done: tasks.filter((t) => t.status === 'done').length,
      in_progress: tasks.filter((t) => t.status === 'in_progress').length,
      overdue: tasks.filter((t) => t.overdue).length,
      signed_off: tasks.filter((t) => t.signed_off_by).length,
      bottlenecks: tasks.filter((t) => t.bottleneck).map((t) => ({ id: t.id, name: t.name, entity_code: t.entity_code, owner_name: t.owner_name, due_date: t.due_date, open_dependents: t.open_dependents })),
    },
    byEntity: [...entityMap.values()],
    recons: {
      total: recons.length,
      byStatus: reconStatus,
      certified: reconStatus.certified || 0,
      unexplainedTotal: r2(recons.reduce((s, x) => s + Math.abs(x.unexplained), 0)),
      highRiskOpen: recons.filter((x) => x.risk === 'high' && x.status !== 'certified').length,
      overTolerance: recons.filter((x) => !x.within_tolerance).length,
    },
    matching: {
      lines: txns.length,
      matched: txns.filter((t) => t.match_group_id).length,
      review: txns.filter((t) => t.group_status === 'review').length,
      unmatched: txns.filter((t) => !t.match_group_id).length,
    },
    journals: {
      total: jes.length,
      draft: jes.filter((j) => j.status === 'draft').length,
      pending: jes.filter((j) => ['submitted', 'reviewed'].includes(j.status)).length,
      approved: jes.filter((j) => j.status === 'approved').length,
      posted: jes.filter((j) => j.status === 'posted').length,
      rejected: jes.filter((j) => j.status === 'rejected').length,
    },
    trend,
    myWork: {
      tasks: myTasks.map((t) => ({ id: t.id, name: t.name, entity_code: t.entity_code, due_date: t.due_date, status: t.status, overdue: t.overdue, blocked: t.blocked })),
      recons: [...myRecons.map((x) => ({ ...x, action: 'Prepare' })), ...toReviewRecons.map((x) => ({ ...x, action: 'Review' })), ...toApproveRecons.map((x) => ({ ...x, action: 'Certify' }))]
        .map((x) => ({ id: x.id, number: x.number, account_name: x.account_name, entity_code: x.entity_code, status: x.status, action: x.action })),
      journals: [...jeToReview.map((j) => ({ ...j, action: 'Review' })), ...jeToApprove.map((j) => ({ ...j, action: 'Approve' })), ...myRejected.map((j) => ({ ...j, action: 'Fix' }))]
        .map((j) => ({ id: j.id, number: j.number, description: j.description, entity_code: j.entity_code, total: j.total, status: j.status, action: j.action })),
    },
  });
});

export default r;
