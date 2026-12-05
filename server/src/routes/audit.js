import { Router } from 'express';
import { all } from '../db.js';
import { verifyChain } from '../audit.js';

const r = Router();

r.get('/', (req, res) => {
  const { object_type, object_id, entity_id, period_id, action, limit = 300 } = req.query;
  const where = [];
  const params = [];
  if (object_type) { where.push('l.object_type = ?'); params.push(object_type); }
  if (object_id) { where.push('l.object_id = ?'); params.push(Number(object_id)); }
  if (entity_id) { where.push('l.entity_id = ?'); params.push(Number(entity_id)); }
  if (period_id) { where.push('(l.period_id = ? OR l.period_id IS NULL)'); params.push(Number(period_id)); }
  if (action) { where.push('l.action LIKE ?'); params.push(`${action}%`); }
  const u = req.user;
  let rows = all(
    `SELECT l.*, a.name AS actor_name, e.code AS entity_code FROM audit_log l
     LEFT JOIN users a ON a.id = l.actor_id LEFT JOIN entities e ON e.id = l.entity_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.id DESC LIMIT ?`,
    ...params, Math.min(Number(limit) || 300, 2000),
  );
  // Scoped users only see entries tied to their entities (and, for auditors, their periods).
  if (u.entityIds) rows = rows.filter((x) => x.entity_id && u.entityIds.includes(x.entity_id));
  if (u.periodIds) rows = rows.filter((x) => !x.period_id || u.periodIds.includes(x.period_id));
  res.json(rows.map((x) => ({ ...x, details: x.details ? JSON.parse(x.details) : null })));
});

r.get('/verify', (req, res) => res.json(verifyChain()));

export default r;
