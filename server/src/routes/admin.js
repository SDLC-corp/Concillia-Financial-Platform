import { Router } from 'express';
import { one, all, run, tx } from '../db.js';
import { requireCap, hashPassword, ROLES } from '../auth.js';
import { audit } from '../audit.js';
import { badRequest, notFound, conflict } from '../util.js';

const r = Router();
r.use(requireCap('configure'));

// ----- users -----
r.get('/users', (req, res) => {
  const users = all('SELECT id, name, email, role, title, active, created_at FROM users ORDER BY name');
  for (const u of users) {
    u.entity_ids = all('SELECT entity_id FROM user_entities WHERE user_id = ?', u.id).map((x) => x.entity_id);
    u.period_ids = all('SELECT period_id FROM user_periods WHERE user_id = ?', u.id).map((x) => x.period_id);
  }
  res.json(users);
});

function saveScopes(userId, entityIds = [], periodIds = []) {
  run('DELETE FROM user_entities WHERE user_id = ?', userId);
  run('DELETE FROM user_periods WHERE user_id = ?', userId);
  for (const e of entityIds) run('INSERT INTO user_entities (user_id, entity_id) VALUES (?,?)', userId, Number(e));
  for (const p of periodIds) run('INSERT INTO user_periods (user_id, period_id) VALUES (?,?)', userId, Number(p));
}

function readUser(body, isNew) {
  const { name, email, role, title = null, password, active = true, entity_ids = [], period_ids = [] } = body || {};
  if (!String(name || '').trim()) throw badRequest('Name is required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ''))) throw badRequest('Enter a valid email');
  if (!ROLES.includes(role)) throw badRequest('Choose a role');
  if (isNew && String(password || '').length < 8) throw badRequest('Password must be at least 8 characters');
  if (!isNew && password && String(password).length < 8) throw badRequest('Password must be at least 8 characters');
  return { name: String(name).trim(), email: String(email).trim().toLowerCase(), role, title, password, active: !!active, entity_ids, period_ids };
}

r.post('/users', (req, res) => {
  const v = readUser(req.body, true);
  if (one('SELECT id FROM users WHERE lower(email) = ?', v.email)) throw conflict('A user with this email already exists');
  const id = tx(() => {
    const { id } = run('INSERT INTO users (name, email, password_hash, role, title, active) VALUES (?,?,?,?,?,?)', v.name, v.email, hashPassword(v.password), v.role, v.title, v.active);
    saveScopes(id, v.entity_ids, v.role === 'auditor' ? v.period_ids : []);
    audit(req.user.id, 'user.created', { objectType: 'user', objectId: id, summary: `User ${v.email} created as ${v.role}` });
    return id;
  });
  res.status(201).json({ id });
});

r.put('/users/:id', (req, res) => {
  const existing = one('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!existing) throw notFound();
  const v = readUser(req.body, false);
  if (existing.id === req.user.id && (v.role !== 'admin' || !v.active)) throw conflict('You cannot remove your own admin access');
  const dupe = one('SELECT id FROM users WHERE lower(email) = ? AND id != ?', v.email, existing.id);
  if (dupe) throw conflict('Another user has this email');
  tx(() => {
    run('UPDATE users SET name = ?, email = ?, role = ?, title = ?, active = ? WHERE id = ?', v.name, v.email, v.role, v.title, v.active, existing.id);
    if (v.password) run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(v.password), existing.id);
    if (!v.active || v.password) run('DELETE FROM sessions WHERE user_id = ?', existing.id);
    saveScopes(existing.id, v.entity_ids, v.role === 'auditor' ? v.period_ids : []);
    const changes = [];
    if (existing.role !== v.role) changes.push(`role ${existing.role} → ${v.role}`);
    if (!!existing.active !== v.active) changes.push(v.active ? 'reactivated' : 'deactivated');
    if (v.password) changes.push('password reset');
    audit(req.user.id, 'user.updated', { objectType: 'user', objectId: existing.id, summary: `User ${v.email} updated${changes.length ? `: ${changes.join(', ')}` : ''}` });
  });
  res.json({ ok: true });
});

// ----- entities -----
r.post('/entities', (req, res) => {
  const { code, name, currency = 'USD', parent_id = null, ownership_pct = 100, owner_id = null } = req.body || {};
  if (!/^[A-Z0-9]{2,8}$/.test(String(code || ''))) throw badRequest('Code must be 2–8 uppercase letters or digits');
  if (!String(name || '').trim()) throw badRequest('Name is required');
  if (!/^[A-Z]{3}$/.test(currency)) throw badRequest('Currency must be a 3-letter ISO code');
  if (one('SELECT id FROM entities WHERE code = ?', code)) throw conflict('Entity code already exists');
  const { id } = run(
    'INSERT INTO entities (code, name, currency, parent_id, ownership_pct, owner_id) VALUES (?,?,?,?,?,?)',
    code, String(name).trim(), currency, parent_id || null, Number(ownership_pct), owner_id || null,
  );
  audit(req.user.id, 'entity.created', { objectType: 'entity', objectId: id, entityId: id, summary: `Entity ${code} ${name} created` });
  res.status(201).json({ id });
});

r.put('/entities/:id', (req, res) => {
  const e = one('SELECT * FROM entities WHERE id = ?', req.params.id);
  if (!e) throw notFound();
  const { name = e.name, parent_id = e.parent_id, ownership_pct = e.ownership_pct, owner_id = e.owner_id } = req.body || {};
  const pct = Number(ownership_pct);
  if (!(pct > 0 && pct <= 100)) throw badRequest('Ownership must be between 0 and 100%');
  if (Number(parent_id) === e.id) throw badRequest('An entity cannot be its own parent');
  run('UPDATE entities SET name = ?, parent_id = ?, ownership_pct = ?, owner_id = ? WHERE id = ?', name, parent_id || null, pct, owner_id || null, e.id);
  audit(req.user.id, 'entity.updated', { objectType: 'entity', objectId: e.id, entityId: e.id, summary: `Entity ${e.code} updated` });
  res.json({ ok: true });
});

// ----- accounts -----
const ACCOUNT_FIELDS = ['number', 'name', 'type', 'risk', 'frequency', 'materiality', 'tolerance', 'owner_id', 'is_bank', 'recon_required', 'active'];

function readAccount(body, base = {}) {
  const v = { ...base, ...Object.fromEntries(ACCOUNT_FIELDS.filter((f) => f in (body || {})).map((f) => [f, body[f]])) };
  if (!String(v.number || '').trim() || !String(v.name || '').trim()) throw badRequest('Number and name are required');
  if (!['asset', 'liability', 'equity', 'revenue', 'expense'].includes(v.type)) throw badRequest('Invalid account type');
  if (!['high', 'medium', 'low'].includes(v.risk)) throw badRequest('Invalid risk');
  if (!['monthly', 'quarterly', 'annual'].includes(v.frequency)) throw badRequest('Invalid frequency');
  v.materiality = Number(v.materiality);
  v.tolerance = Number(v.tolerance);
  if (!(v.materiality >= 0) || !(v.tolerance >= 0)) throw badRequest('Materiality and tolerance must be zero or more');
  v.is_bank = v.is_bank ? 1 : 0;
  v.recon_required = v.recon_required ? 1 : 0;
  v.active = v.active === undefined ? 1 : v.active ? 1 : 0;
  v.owner_id = v.owner_id || null;
  return v;
}

r.post('/accounts', (req, res) => {
  const entityId = Number(req.body?.entity_id);
  if (!one('SELECT id FROM entities WHERE id = ?', entityId)) throw badRequest('Choose an entity');
  const v = readAccount(req.body, { risk: 'medium', frequency: 'monthly', materiality: 5000, tolerance: 1, recon_required: 1, is_bank: 0 });
  if (one('SELECT id FROM accounts WHERE entity_id = ? AND number = ?', entityId, v.number)) throw conflict('Account number already exists for this entity');
  const { id } = run(
    `INSERT INTO accounts (entity_id, number, name, type, risk, frequency, materiality, tolerance, owner_id, is_bank, recon_required, active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    entityId, v.number, v.name, v.type, v.risk, v.frequency, v.materiality, v.tolerance, v.owner_id, v.is_bank, v.recon_required, v.active,
  );
  audit(req.user.id, 'account.created', { objectType: 'account', objectId: id, entityId, summary: `Account ${v.number} ${v.name} created` });
  res.status(201).json({ id });
});

r.put('/accounts/:id', (req, res) => {
  const a = one('SELECT * FROM accounts WHERE id = ?', req.params.id);
  if (!a) throw notFound();
  const v = readAccount(req.body, a);
  run(
    `UPDATE accounts SET number = ?, name = ?, type = ?, risk = ?, frequency = ?, materiality = ?, tolerance = ?, owner_id = ?,
       is_bank = ?, recon_required = ?, active = ? WHERE id = ?`,
    v.number, v.name, v.type, v.risk, v.frequency, v.materiality, v.tolerance, v.owner_id, v.is_bank, v.recon_required, v.active, a.id,
  );
  const changed = ACCOUNT_FIELDS.filter((f) => String(a[f] ?? '') !== String(v[f] ?? '')).map((f) => `${f}: ${a[f]} → ${v[f]}`);
  audit(req.user.id, 'account.updated', { objectType: 'account', objectId: a.id, entityId: a.entity_id, summary: `Account ${a.number} updated${changed.length ? ` (${changed.join('; ')})` : ''}` });
  res.json({ ok: true });
});

export default r;
