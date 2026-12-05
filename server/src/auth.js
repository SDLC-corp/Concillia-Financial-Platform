import crypto from 'node:crypto';
import { one, all, run } from './db.js';
import { HttpError, forbidden } from './util.js';

export const ROLES = ['admin', 'cfo', 'controller', 'preparer', 'reviewer', 'approver', 'auditor'];

export const ROLE_LABELS = {
  admin: 'Administrator',
  cfo: 'CFO',
  controller: 'Controller',
  preparer: 'Preparer',
  reviewer: 'Reviewer',
  approver: 'Approver',
  auditor: 'Auditor (read-only)',
};

/**
 * Capabilities per role. Segregation of duties is enforced separately, by identity:
 * nobody can review or approve work they prepared.
 */
export const CAPS = {
  admin: ['prepare', 'review', 'approve', 'lock', 'manage_close', 'configure'],
  cfo: ['review', 'approve', 'lock', 'manage_close'],
  controller: ['prepare', 'review', 'approve', 'manage_close'],
  preparer: ['prepare'],
  reviewer: ['prepare', 'review'],
  approver: ['prepare', 'review', 'approve'],
  auditor: [],
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString();
  run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)', token, userId, expires);
  return token;
}

export function loadUser(id) {
  const u = one('SELECT id, name, email, role, title, active FROM users WHERE id = ?', id);
  if (!u) return null;
  const entityIds = all('SELECT entity_id FROM user_entities WHERE user_id = ?', id).map((r) => r.entity_id);
  const periodIds = all('SELECT period_id FROM user_periods WHERE user_id = ?', id).map((r) => r.period_id);
  return {
    ...u,
    entityIds: entityIds.length ? entityIds : null,
    periodIds: u.role === 'auditor' && periodIds.length ? periodIds : null,
    caps: CAPS[u.role] || [],
  };
}

export function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Not signed in');
  const session = one('SELECT user_id, expires_at FROM sessions WHERE token = ?', token);
  if (!session || session.expires_at < new Date().toISOString()) throw new HttpError(401, 'Session expired');
  const user = loadUser(session.user_id);
  if (!user || !user.active) throw new HttpError(401, 'Account disabled');
  req.user = user;
  req.token = token;
  if (user.role === 'auditor' && req.method !== 'GET' && !req.originalUrl.startsWith('/api/auth/logout')) {
    throw forbidden('Auditor access is read-only');
  }
  next();
}

export const hasCap = (user, cap) => user.caps.includes(cap);

export function requireCap(cap) {
  return (req, res, next) => {
    if (!hasCap(req.user, cap)) throw forbidden(`Your role (${ROLE_LABELS[req.user.role]}) cannot perform this action`);
    next();
  };
}

export function assertCap(user, cap) {
  if (!hasCap(user, cap)) throw forbidden(`Your role (${ROLE_LABELS[user.role]}) cannot perform this action`);
}

// ---------- data scoping ----------
export const canSeeEntity = (u, id) => !u.entityIds || u.entityIds.includes(Number(id));
export const canSeePeriod = (u, id) => !u.periodIds || u.periodIds.includes(Number(id));

export function assertEntity(u, id) {
  if (!canSeeEntity(u, id)) throw forbidden('You do not have access to this entity');
}
export function assertPeriod(u, id) {
  if (!canSeePeriod(u, id)) throw forbidden('You do not have access to this period');
}

export function scopeRows(u, rows, entityKey = 'entity_id', periodKey = 'period_id') {
  return rows.filter(
    (r) => canSeeEntity(u, r[entityKey]) && (!periodKey || r[periodKey] == null || canSeePeriod(u, r[periodKey])),
  );
}

/** Segregation of duties: the acting user must not be any of the listed earlier actors. */
export function assertSoD(user, priorActorIds, what) {
  if (priorActorIds.filter(Boolean).includes(user.id)) {
    throw forbidden(`Segregation of duties: you cannot ${what} work you prepared or reviewed`);
  }
}
