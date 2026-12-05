import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, hasCap, assertEntity, assertPeriod, scopeRows } from '../auth.js';
import { audit } from '../audit.js';
import { enrichTasks, generateCloseTasks } from '../closeService.js';
import { assertPeriodOpen, getPeriod } from './periods.js';
import { notFound, badRequest, forbidden, conflict, nowIso, workdayDate } from '../util.js';

const r = Router();

const TASK_SQL = `
  SELECT t.*, e.code AS entity_code, e.name AS entity_name, o.name AS owner_name,
         c.name AS completed_by_name, s.name AS signed_off_by_name
  FROM close_tasks t
  JOIN entities e ON e.id = t.entity_id
  LEFT JOIN users o ON o.id = t.owner_id
  LEFT JOIN users c ON c.id = t.completed_by
  LEFT JOIN users s ON s.id = t.signed_off_by`;

export function loadTasks(user, periodId, entityId) {
  // Enrich against the full period so cross-entity dependencies resolve, then filter.
  const tasks = enrichTasks(all(`${TASK_SQL} WHERE t.period_id = ? ORDER BY t.wd_offset, t.entity_id, t.id`, periodId));
  return scopeRows(user, tasks).filter((t) => !entityId || t.entity_id === Number(entityId));
}

function getTask(id) {
  const t = one('SELECT * FROM close_tasks WHERE id = ?', id);
  if (!t) throw notFound('Task not found');
  return t;
}

r.get('/tasks', (req, res) => {
  const { period_id, entity_id } = req.query;
  if (!period_id) throw badRequest('period_id is required');
  assertPeriod(req.user, period_id);
  res.json(loadTasks(req.user, period_id, entity_id));
});

r.post('/tasks/:id/status', (req, res) => {
  const t = getTask(req.params.id);
  assertEntity(req.user, t.entity_id);
  assertPeriodOpen(t.period_id);
  const status = req.body?.status;
  if (!['not_started', 'in_progress', 'done'].includes(status)) throw badRequest('Invalid status');
  if (t.owner_id !== req.user.id && !hasCap(req.user, 'manage_close')) throw forbidden('Only the task owner or a close manager can update this task');
  if (status !== 'not_started') {
    const deps = JSON.parse(t.depends_on || '[]');
    if (deps.length) {
      const open = all(`SELECT name FROM close_tasks WHERE id IN (${deps.map(() => '?').join(',')}) AND status != 'done'`, ...deps);
      if (open.length) throw conflict(`Blocked by: ${open.map((o) => o.name).join(', ')}`);
    }
  }
  if (status === t.status) return res.json(t);
  if (t.status === 'done') {
    const openDependents = all("SELECT id, depends_on FROM close_tasks WHERE period_id = ? AND status != 'not_started'", t.period_id)
      .filter((d) => JSON.parse(d.depends_on).includes(t.id));
    if (openDependents.length) throw conflict('Downstream tasks have already started; reopen them first');
  }
  run(
    `UPDATE close_tasks SET status = ?, completed_by = ?, completed_at = ?,
       signed_off_by = CASE WHEN ? = 'done' THEN signed_off_by ELSE NULL END,
       signed_off_at = CASE WHEN ? = 'done' THEN signed_off_at ELSE NULL END
     WHERE id = ?`,
    status, status === 'done' ? req.user.id : null, status === 'done' ? nowIso() : null, status, status, t.id,
  );
  audit(req.user.id, 'task.status', {
    objectType: 'task', objectId: t.id, entityId: t.entity_id, periodId: t.period_id,
    summary: `"${t.name}" ${t.status.replace('_', ' ')} → ${status.replace('_', ' ')}`,
  });
  res.json(getTask(t.id));
});

r.post('/tasks/:id/signoff', requireCap('review'), (req, res) => {
  const t = getTask(req.params.id);
  assertEntity(req.user, t.entity_id);
  assertPeriodOpen(t.period_id);
  if (t.status !== 'done') throw conflict('Only completed tasks can be signed off');
  if (t.signed_off_by) throw conflict('Task is already signed off');
  if (t.completed_by === req.user.id) throw forbidden('Segregation of duties: you cannot sign off a task you completed');
  run('UPDATE close_tasks SET signed_off_by = ?, signed_off_at = ? WHERE id = ?', req.user.id, nowIso(), t.id);
  audit(req.user.id, 'task.signoff', { objectType: 'task', objectId: t.id, entityId: t.entity_id, periodId: t.period_id, summary: `Signed off "${t.name}"` });
  res.json(getTask(t.id));
});

r.patch('/tasks/:id', (req, res) => {
  const t = getTask(req.params.id);
  assertEntity(req.user, t.entity_id);
  assertPeriodOpen(t.period_id);
  const manager = hasCap(req.user, 'manage_close');
  if (!manager && t.owner_id !== req.user.id) throw forbidden('Only the task owner or a close manager can edit this task');
  const { notes, owner_id } = req.body || {};
  if (owner_id !== undefined && !manager) throw forbidden('Only a close manager can reassign tasks');
  run(
    'UPDATE close_tasks SET notes = COALESCE(?, notes), owner_id = COALESCE(?, owner_id) WHERE id = ?',
    notes ?? null, owner_id ?? null, t.id,
  );
  audit(req.user.id, 'task.updated', {
    objectType: 'task', objectId: t.id, entityId: t.entity_id, periodId: t.period_id,
    summary: `Updated "${t.name}"${owner_id ? ' (reassigned)' : ''}`,
  });
  res.json(getTask(t.id));
});

r.post('/tasks', requireCap('manage_close'), (req, res) => {
  const { period_id, entity_id, name, category = 'Ad hoc', owner_id, wd_offset = 1, depends_on = [] } = req.body || {};
  if (!period_id || !entity_id || !String(name || '').trim()) throw badRequest('Period, entity and name are required');
  assertEntity(req.user, entity_id);
  const p = assertPeriodOpen(period_id);
  const wd = Number(wd_offset);
  if (!Number.isInteger(wd) || wd === 0) throw badRequest('Workday must be a non-zero whole number (e.g. -2 or 3)');
  const { id } = run(
    `INSERT INTO close_tasks (period_id, entity_id, name, category, owner_id, wd_offset, due_date, depends_on)
     VALUES (?,?,?,?,?,?,?,?)`,
    p.id, entity_id, String(name).trim(), category, owner_id || null, wd, workdayDate(p.end_date, wd), JSON.stringify(depends_on.map(Number)),
  );
  audit(req.user.id, 'task.created', { objectType: 'task', objectId: id, entityId: entity_id, periodId: p.id, summary: `Added task "${name}"` });
  res.status(201).json(getTask(id));
});

r.post('/generate', requireCap('manage_close'), (req, res) => {
  const p = assertPeriodOpen(req.body?.period_id);
  const n = tx(() => generateCloseTasks(p.id));
  if (!n) throw conflict('Tasks already exist for this period, or no active template');
  audit(req.user.id, 'close.generated', { objectType: 'period', objectId: p.id, periodId: p.id, summary: `Generated ${n} close tasks for ${p.label}` });
  res.json({ created: n });
});

// ----- templates -----
r.get('/templates', (req, res) => {
  const templates = all('SELECT * FROM close_templates ORDER BY id');
  for (const t of templates) {
    t.tasks = all(
      `SELECT tt.*, u.name AS owner_name FROM template_tasks tt LEFT JOIN users u ON u.id = tt.owner_id
       WHERE template_id = ? ORDER BY wd_offset, sort, id`,
      t.id,
    ).map((x) => ({ ...x, depends_on: JSON.parse(x.depends_on) }));
  }
  res.json(templates);
});

function validateTemplateTask(body) {
  const { name, category = 'General', scope = 'entity', owner_id = null, wd_offset, depends_on = [] } = body || {};
  if (!String(name || '').trim()) throw badRequest('Name is required');
  const wd = Number(wd_offset);
  if (!Number.isInteger(wd) || wd === 0) throw badRequest('Workday must be a non-zero whole number');
  if (!['entity', 'group'].includes(scope)) throw badRequest('Scope must be entity or group');
  return { name: String(name).trim(), category, scope, owner_id: owner_id || null, wd, deps: JSON.stringify((depends_on || []).map(Number)) };
}

r.post('/templates/:id/tasks', requireCap('configure'), (req, res) => {
  if (!one('SELECT id FROM close_templates WHERE id = ?', req.params.id)) throw notFound();
  const v = validateTemplateTask(req.body);
  const { id } = run(
    'INSERT INTO template_tasks (template_id, name, category, scope, owner_id, wd_offset, depends_on) VALUES (?,?,?,?,?,?,?)',
    req.params.id, v.name, v.category, v.scope, v.owner_id, v.wd, v.deps,
  );
  audit(req.user.id, 'template.task_added', { objectType: 'template_task', objectId: id, summary: `Template task "${v.name}" added (WD${v.wd})` });
  res.status(201).json({ id });
});

r.put('/template-tasks/:id', requireCap('configure'), (req, res) => {
  if (!one('SELECT id FROM template_tasks WHERE id = ?', req.params.id)) throw notFound();
  const v = validateTemplateTask(req.body);
  run(
    'UPDATE template_tasks SET name = ?, category = ?, scope = ?, owner_id = ?, wd_offset = ?, depends_on = ? WHERE id = ?',
    v.name, v.category, v.scope, v.owner_id, v.wd, v.deps, req.params.id,
  );
  audit(req.user.id, 'template.task_updated', { objectType: 'template_task', objectId: Number(req.params.id), summary: `Template task "${v.name}" updated` });
  res.json({ ok: true });
});

r.delete('/template-tasks/:id', requireCap('configure'), (req, res) => {
  const tt = one('SELECT * FROM template_tasks WHERE id = ?', req.params.id);
  if (!tt) throw notFound();
  tx(() => {
    for (const o of all('SELECT id, depends_on FROM template_tasks WHERE template_id = ?', tt.template_id)) {
      const deps = JSON.parse(o.depends_on).filter((d) => d !== tt.id);
      run('UPDATE template_tasks SET depends_on = ? WHERE id = ?', JSON.stringify(deps), o.id);
    }
    run('DELETE FROM template_tasks WHERE id = ?', tt.id);
    audit(req.user.id, 'template.task_removed', { objectType: 'template_task', objectId: tt.id, summary: `Template task "${tt.name}" removed` });
  });
  res.json({ ok: true });
});

export { getPeriod };
export default r;
