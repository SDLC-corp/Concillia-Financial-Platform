import crypto from 'node:crypto';
import { one, all, run } from './db.js';

const GENESIS = '0'.repeat(64);

function computeHash(prevHash, e) {
  const payload = JSON.stringify([
    e.ts, e.actor_id, e.action, e.object_type, e.object_id, e.entity_id, e.period_id, e.summary, e.details,
  ]);
  return crypto.createHash('sha256').update(`${prevHash}|${payload}`).digest('hex');
}

/**
 * Appends an entry to the hash-chained, append-only audit log.
 * The table has triggers that reject UPDATE and DELETE.
 */
export function audit(actorId, action, opts = {}) {
  const { objectType = null, objectId = null, entityId = null, periodId = null, summary = '', details = null, ts } = opts;
  const last = one('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
  const entry = {
    ts: ts || new Date().toISOString(),
    actor_id: actorId ?? null,
    action,
    object_type: objectType,
    object_id: objectId ?? null,
    entity_id: entityId ?? null,
    period_id: periodId ?? null,
    summary,
    details: details ? JSON.stringify(details) : null,
  };
  const prev = last ? last.hash : GENESIS;
  const hash = computeHash(prev, entry);
  run(
    `INSERT INTO audit_log (ts, actor_id, action, object_type, object_id, entity_id, period_id, summary, details, prev_hash, hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    entry.ts, entry.actor_id, entry.action, entry.object_type, entry.object_id, entry.entity_id, entry.period_id,
    entry.summary, entry.details, prev, hash,
  );
  return hash;
}

/** Recomputes every hash in order. Any edit to a stored row breaks the chain from that row on. */
export function verifyChain() {
  const rows = all('SELECT * FROM audit_log ORDER BY id');
  let prev = GENESIS;
  for (const r of rows) {
    if (r.prev_hash !== prev || computeHash(prev, r) !== r.hash) {
      return { ok: false, count: rows.length, brokenAt: r.id };
    }
    prev = r.hash;
  }
  return { ok: true, count: rows.length, brokenAt: null, head: prev };
}
