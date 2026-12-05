import { Router } from 'express';
import { one, all, run } from '../db.js';
import { verifyPassword, createSession, authenticate, loadUser } from '../auth.js';
import { audit } from '../audit.js';
import { HttpError, badRequest } from '../util.js';

const r = Router();

r.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw badRequest('Email and password are required');
  const u = one('SELECT * FROM users WHERE lower(email) = lower(?)', String(email).trim());
  if (!u || !u.active || !verifyPassword(String(password), u.password_hash)) {
    audit(u?.id ?? null, 'auth.login_failed', { objectType: 'user', objectId: u?.id, summary: `Failed sign-in for ${String(email).trim()}` });
    throw new HttpError(401, 'Invalid email or password');
  }
  const token = createSession(u.id);
  audit(u.id, 'auth.login', { objectType: 'user', objectId: u.id, summary: `${u.name} signed in` });
  res.json({ token, user: loadUser(u.id) });
});

r.post('/logout', authenticate, (req, res) => {
  run('DELETE FROM sessions WHERE token = ?', req.token);
  audit(req.user.id, 'auth.logout', { objectType: 'user', objectId: req.user.id, summary: `${req.user.name} signed out` });
  res.json({ ok: true });
});

r.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

/** Lists the seeded demo accounts for the sign-in screen. Disable with DEMO_LOGINS=off. */
r.get('/demo-users', (req, res) => {
  if (process.env.DEMO_LOGINS === 'off') return res.json([]);
  res.json(all("SELECT name, email, role, title FROM users WHERE active = 1 AND email LIKE '%@concillia.demo' ORDER BY id"));
});

export default r;
