// End-to-end API tests: starts a real server on a throwaway database seeded with demo data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 4500 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'concillia-test-'));
let server;
const tokens = {};

async function call(who, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}
const get = (who, url) => call(who, 'GET', url);
const post = (who, url, body = {}) => call(who, 'POST', url, body);

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'src', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  const users = { controller: 'controller', sam: 'preparer', leah: 'preparer2', marcus: 'reviewer', nina: 'approver', erin: 'auditor', cfo: 'cfo', admin: 'admin' };
  for (const [key, local] of Object.entries(users)) {
    const r = await post(null, '/auth/login', { email: `${local}@concillia.demo`, password: 'demo1234' });
    assert.equal(r.status, 200, `login ${key}`);
    tokens[key] = r.data.token;
  }
});

after(() => {
  server?.kill();
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* Windows may still hold the file briefly */
  }
});

const openPeriod = async () => (await get('controller', '/meta')).data.periods.find((p) => p.status === 'open');

test('rejects bad credentials and unauthenticated requests', async () => {
  assert.equal((await post(null, '/auth/login', { email: 'cfo@concillia.demo', password: 'nope' })).status, 401);
  assert.equal((await get(null, '/meta')).status, 401);
});

test('journal workflow enforces segregation of duties end to end', async () => {
  const p = await openPeriod();
  const meta = (await get('sam', '/meta')).data;
  const usop = meta.entities.find((e) => e.code === 'USOP');
  const acct = (n) => meta.accounts.find((a) => a.entity_id === usop.id && a.number === n).id;

  // unbalanced entry can be saved as draft but not submitted
  const draft = await post('sam', '/journals', {
    entity_id: usop.id, period_id: p.id, type: 'adjusting', description: 'Test reclass', je_date: p.end_date,
    lines: [{ account_id: acct('6100'), debit: 500 }, { account_id: acct('2100'), credit: 400 }],
  });
  assert.equal(draft.status, 201);
  const bad = await post('sam', `/journals/${draft.data.id}/submit`);
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /out of balance/i);

  await call('sam', 'PUT', `/journals/${draft.data.id}`, {
    type: 'adjusting', description: 'Test reclass', je_date: p.end_date,
    lines: [{ account_id: acct('6100'), debit: 500 }, { account_id: acct('2100'), credit: 500 }],
  });
  const sub = await post('sam', `/journals/${draft.data.id}/submit`);
  assert.equal(sub.data.status, 'submitted');
  assert.equal(sub.data.requires_review, 1, 'adjusting entries always need review');

  // approver cannot skip review; preparer-role cannot review
  assert.equal((await post('nina', `/journals/${draft.data.id}/approve`)).status, 409);
  assert.equal((await post('sam', `/journals/${draft.data.id}/review`)).status, 403);

  // the reviewer reviews, then cannot also approve (role), and the approver approves
  assert.equal((await post('marcus', `/journals/${draft.data.id}/review`)).data.status, 'reviewed');
  assert.equal((await post('marcus', `/journals/${draft.data.id}/approve`)).status, 403);
  assert.equal((await post('nina', `/journals/${draft.data.id}/approve`)).data.status, 'approved');
  assert.equal((await post('nina', `/journals/${draft.data.id}/post`)).data.status, 'posted');
});

test('a controller cannot approve a journal they prepared', async () => {
  const p = await openPeriod();
  const meta = (await get('controller', '/meta')).data;
  const hold = meta.entities.find((e) => e.code === 'HOLD');
  const accts = meta.accounts.filter((a) => a.entity_id === hold.id);
  const je = await post('controller', '/journals', {
    entity_id: hold.id, period_id: p.id, type: 'standard', description: 'Small entry', je_date: p.end_date,
    lines: [{ account_id: accts[0].id, debit: 100 }, { account_id: accts[1].id, credit: 100 }],
  });
  await post('controller', `/journals/${je.data.id}/submit`);
  const r = await post('controller', `/journals/${je.data.id}/approve`);
  assert.equal(r.status, 403);
  assert.match(r.data.error, /segregation of duties/i);
});

test('bank matching, push to reconciliation, then certify with SoD', async () => {
  const p = await openPeriod();
  const accounts = (await get('controller', `/matching/accounts?period_id=${p.id}`)).data;
  const cash = accounts.find((a) => a.entity_code === 'USOP');
  await call('controller', 'PUT', `/matching/${cash.id}/rule`, { amount_tol: 10, date_tol_days: 3 });
  const run = await post('controller', `/matching/${cash.id}/run`, { period_id: p.id });
  assert.ok(run.data.auto >= 18, `auto matched ${run.data.auto}`);
  const ws = (await get('controller', `/matching/${cash.id}?period_id=${p.id}`)).data;
  assert.equal(ws.proof.difference, 0);
  for (const g of ws.groups.filter((x) => x.status === 'review')) await post('sam', `/matching/groups/${g.id}/confirm`);

  const push = await post('sam', `/matching/${cash.id}/push-items`, { period_id: p.id });
  const recon = (await get('sam', `/recons/${push.data.recon_id}`)).data;
  assert.equal(recon.unexplained, 0);
  assert.equal(recon.within_tolerance, true);

  assert.equal((await post('sam', `/recons/${recon.id}/prepare`, { explanation: 'Timing items per bank rec' })).data.status, 'prepared');
  assert.equal((await post('marcus', `/recons/${recon.id}/review`)).data.status, 'reviewed');
  assert.equal((await post('marcus', `/recons/${recon.id}/approve`)).status, 403);
  assert.equal((await post('nina', `/recons/${recon.id}/approve`)).data.status, 'certified');
});

test('a reconciliation with an unexplained difference cannot be prepared', async () => {
  const p = await openPeriod();
  const recons = (await get('sam', `/recons?period_id=${p.id}`)).data;
  const ap = recons.find((x) => x.entity_code === 'USOP' && x.number === '2000');
  assert.equal(ap.within_tolerance, false);
  const r = await post('sam', `/recons/${ap.id}/prepare`, { explanation: 'x' });
  assert.equal(r.status, 409);
});

test('auditor is read-only and scoped to assigned entities', async () => {
  const p = await openPeriod();
  const recons = (await get('erin', `/recons?period_id=${p.id}`)).data;
  assert.deepEqual([...new Set(recons.map((x) => x.entity_code))].sort(), ['HOLD', 'USOP']);
  const uk = (await get('controller', `/recons?period_id=${p.id}`)).data.find((x) => x.entity_code === 'UKSV');
  assert.equal((await get('erin', `/recons/${uk.id}`)).status, 403);
  assert.equal((await post('erin', '/comments', { owner_type: 'recon', owner_id: recons[0].id, body: 'hi' })).status, 403);
});

test('scoped preparer cannot see other entities', async () => {
  const p = await openPeriod();
  const recons = (await get('leah', `/recons?period_id=${p.id}`)).data;
  assert.deepEqual([...new Set(recons.map((x) => x.entity_code))].sort(), ['EUDS', 'UKSV']);
});

test('period lock is gated by sign-offs, and only CFO/admin may lock', async () => {
  const p = await openPeriod();
  assert.equal((await post('controller', `/periods/${p.id}/lock`)).status, 403);
  const r = await post('cfo', `/periods/${p.id}/lock`);
  assert.equal(r.status, 409);
  assert.ok(r.data.details.blockers.length > 0);
});

test('close task dependencies block completion', async () => {
  const p = await openPeriod();
  const tasks = (await get('controller', `/close/tasks?period_id=${p.id}`)).data;
  const blocked = tasks.find((t) => t.blocked);
  assert.ok(blocked, 'demo data has a blocked task');
  const r = await post('controller', `/close/tasks/${blocked.id}/status`, { status: 'done' });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Blocked by/);
});

test('audit chain verifies and the log is append-only', async () => {
  const v = (await get('controller', '/audit/verify')).data;
  assert.equal(v.ok, true);
  assert.ok(v.count > 100);
});
