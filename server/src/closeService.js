import { one, all, run } from './db.js';
import { workdayDate, todayIso } from './util.js';

export function isReconDue(frequency, month) {
  if (frequency === 'monthly') return true;
  if (frequency === 'quarterly') return month % 3 === 0;
  return month === 12;
}

/** Instantiates the active close template for a period. Returns the number of tasks created. */
export function generateCloseTasks(periodId) {
  const period = one('SELECT * FROM periods WHERE id = ?', periodId);
  if (!period) return 0;
  if (one('SELECT COUNT(*) AS c FROM close_tasks WHERE period_id = ?', periodId).c > 0) return 0;
  const tpl = one('SELECT * FROM close_templates WHERE active = 1 ORDER BY id LIMIT 1');
  if (!tpl) return 0;

  const templateTasks = all('SELECT * FROM template_tasks WHERE template_id = ? ORDER BY wd_offset, sort, id', tpl.id);
  const entities = all('SELECT * FROM entities ORDER BY id');
  const parent = entities.find((e) => !e.parent_id) || entities[0];

  const byKey = new Map(); // `${templateTaskId}:${entityId}` -> task id
  const byTemplate = new Map(); // templateTaskId -> [task ids]
  const created = [];

  for (const tt of templateTasks) {
    const targets = tt.scope === 'group' ? [parent] : entities;
    for (const e of targets) {
      const { id } = run(
        `INSERT INTO close_tasks (period_id, entity_id, template_task_id, name, category, owner_id, wd_offset, due_date)
         VALUES (?,?,?,?,?,?,?,?)`,
        periodId, e.id, tt.id, tt.name, tt.category, tt.owner_id || e.owner_id || null, tt.wd_offset,
        workdayDate(period.end_date, tt.wd_offset),
      );
      byKey.set(`${tt.id}:${e.id}`, id);
      byTemplate.set(tt.id, [...(byTemplate.get(tt.id) || []), id]);
      created.push({ id, tt, entity: e });
    }
  }

  for (const c of created) {
    const deps = JSON.parse(c.tt.depends_on || '[]').flatMap((depId) => {
      const same = byKey.get(`${depId}:${c.entity.id}`);
      return same ? [same] : byTemplate.get(depId) || [];
    });
    run('UPDATE close_tasks SET depends_on = ? WHERE id = ?', JSON.stringify(deps), c.id);
  }
  return created.length;
}

/** Creates reconciliation records for every account due in this period. Returns count created. */
export function generateReconciliations(periodId) {
  const period = one('SELECT * FROM periods WHERE id = ?', periodId);
  if (!period) return 0;
  const accounts = all('SELECT * FROM accounts WHERE active = 1 AND recon_required = 1');
  let n = 0;
  for (const a of accounts) {
    if (!isReconDue(a.frequency, period.month)) continue;
    const r = run(
      'INSERT OR IGNORE INTO reconciliations (account_id, period_id) VALUES (?, ?)',
      a.id, periodId,
    );
    n += r.changes;
  }
  return n;
}

/**
 * Adds derived fields to close tasks: deps, blocked, overdue, open_dependents, bottleneck, critical.
 * Critical path = the dependency chain that ends at the latest-scheduled task.
 */
export function enrichTasks(tasks, today = todayIso()) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const dependents = new Map();
  for (const t of tasks) {
    t.deps = JSON.parse(t.depends_on || '[]');
    for (const d of t.deps) dependents.set(d, [...(dependents.get(d) || []), t.id]);
  }
  for (const t of tasks) {
    const deps = t.deps.map((d) => byId.get(d)).filter(Boolean);
    t.blocked = t.status !== 'done' && deps.some((d) => d.status !== 'done');
    t.overdue = t.status !== 'done' && t.due_date < today;
    t.open_dependents = (dependents.get(t.id) || []).filter((id) => byId.get(id)?.status !== 'done').length;
    t.bottleneck = t.overdue && t.open_dependents > 0;
    t.critical = false;
  }
  if (tasks.length) {
    const maxWd = Math.max(...tasks.map((t) => t.wd_offset));
    let cur = tasks.filter((t) => t.wd_offset === maxWd).sort((a, b) => (a.status === 'done') - (b.status === 'done'))[0];
    const seen = new Set();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur.critical = true;
      const deps = cur.deps.map((d) => byId.get(d)).filter(Boolean);
      if (!deps.length) break;
      deps.sort((a, b) => b.wd_offset - a.wd_offset || (a.status === 'done') - (b.status === 'done'));
      cur = deps[0];
    }
  }
  return tasks;
}
