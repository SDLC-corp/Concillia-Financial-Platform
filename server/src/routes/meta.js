import { Router } from 'express';
import { all } from '../db.js';
import { scopeRows, canSeePeriod, ROLE_LABELS } from '../auth.js';
import { todayIso } from '../util.js';
import { REVIEW_THRESHOLD } from '../journalService.js';

const r = Router();

/** Reference data the UI needs everywhere, filtered to the signed-in user's scope. */
r.get('/', (req, res) => {
  const u = req.user;
  const entities = scopeRows(u, all('SELECT * FROM entities ORDER BY id'), 'id', null);
  const periods = all('SELECT * FROM periods ORDER BY year DESC, month DESC').filter((p) => canSeePeriod(u, p.id));
  const accounts = scopeRows(
    u,
    all(`SELECT a.*, e.code AS entity_code, e.currency FROM accounts a JOIN entities e ON e.id = a.entity_id
         WHERE a.active = 1 ORDER BY a.entity_id, a.number`),
    'entity_id',
    null,
  );
  const users = all('SELECT id, name, email, role, title, active FROM users ORDER BY name');
  res.json({ entities, periods, accounts, users, roleLabels: ROLE_LABELS, today: todayIso(), reviewThreshold: REVIEW_THRESHOLD });
});

export default r;
