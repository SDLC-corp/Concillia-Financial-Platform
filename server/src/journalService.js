import { one, all, run } from './db.js';
import { audit } from './audit.js';
import { r2, nowIso, badRequest } from './util.js';

/** Approvals needed: entries of 10,000 or more, and all adjusting entries, need a reviewer before the approver. */
export const REVIEW_THRESHOLD = 10000;
export const needsReview = (type, total) => type === 'adjusting' || total >= REVIEW_THRESHOLD;

export function nextJeNumber(periodId) {
  const p = one('SELECT month FROM periods WHERE id = ?', periodId);
  const prefix = `JE-${String(p.month).padStart(2, '0')}-`;
  const rows = all('SELECT number FROM journal_entries WHERE number LIKE ?', `${prefix}%`);
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/** Validates lines for an entity. Returns totals. Throws on structural problems. */
export function validateLines(entityId, lines, { requireBalanced }) {
  if (!Array.isArray(lines)) throw badRequest('Lines are required');
  let debit = 0;
  let credit = 0;
  lines.forEach((l, i) => {
    const acct = one('SELECT id, entity_id FROM accounts WHERE id = ? AND active = 1', l.account_id);
    if (!acct) throw badRequest(`Line ${i + 1}: choose an account`);
    if (acct.entity_id !== Number(entityId)) throw badRequest(`Line ${i + 1}: account belongs to another entity`);
    const d = r2(l.debit || 0);
    const c = r2(l.credit || 0);
    if (d < 0 || c < 0) throw badRequest(`Line ${i + 1}: amounts cannot be negative`);
    if (requireBalanced && ((d > 0 && c > 0) || (d === 0 && c === 0))) {
      throw badRequest(`Line ${i + 1}: enter either a debit or a credit`);
    }
    debit += d;
    credit += c;
  });
  debit = r2(debit);
  credit = r2(credit);
  if (requireBalanced) {
    if (lines.length < 2) throw badRequest('A journal needs at least two lines');
    if (debit !== credit) throw badRequest(`Entry is out of balance: debits ${debit.toFixed(2)} ≠ credits ${credit.toFixed(2)}`);
    if (debit === 0) throw badRequest('Entry total cannot be zero');
  }
  return { debit, credit };
}

/**
 * The MVP stands in for the ERP: posting moves the GL balance on the period's reconciliations.
 * A certified reconciliation that receives a posting goes back to in progress, because it must be re-certified.
 */
export function applyPostingToRecons(je, actorId) {
  const lines = all('SELECT account_id, debit, credit FROM journal_lines WHERE je_id = ?', je.id);
  const net = new Map();
  for (const l of lines) net.set(l.account_id, r2((net.get(l.account_id) || 0) + l.debit - l.credit));
  for (const [accountId, amount] of net) {
    const rec = one('SELECT * FROM reconciliations WHERE account_id = ? AND period_id = ?', accountId, je.period_id);
    if (!rec || amount === 0) continue;
    const reopen = ['prepared', 'reviewed', 'certified'].includes(rec.status);
    run(
      `UPDATE reconciliations SET gl_balance = ?, status = CASE WHEN ? THEN 'in_progress' ELSE status END,
         preparer_id = CASE WHEN ? THEN NULL ELSE preparer_id END,
         reviewer_id = CASE WHEN ? THEN NULL ELSE reviewer_id END,
         approver_id = CASE WHEN ? THEN NULL ELSE approver_id END
       WHERE id = ?`,
      r2(rec.gl_balance + amount), reopen, reopen, reopen, reopen, rec.id,
    );
    audit(actorId, 'recon.gl_updated', {
      objectType: 'recon', objectId: rec.id, entityId: je.entity_id, periodId: je.period_id,
      summary: `GL balance moved ${amount.toFixed(2)} by ${je.number}${reopen ? '; certification reset, re-certification required' : ''}`,
    });
  }
}

/** Creates the reversing entry for an auto-reverse journal in the target period (status: approved, ready to post). */
export function createReversal(je, targetPeriod, actorId) {
  const exists = one('SELECT id FROM journal_entries WHERE reversal_of = ?', je.id);
  if (exists) return null;
  const number = nextJeNumber(targetPeriod.id);
  const { id } = run(
    `INSERT INTO journal_entries (entity_id, period_id, number, type, description, je_date, auto_reverse, reversal_of,
       requires_review, status, total, preparer_id, submitted_at, approver_id, approved_at)
     VALUES (?,?,?,?,?,?,0,?,0,'approved',?,?,?,?,?)`,
    je.entity_id, targetPeriod.id, number, 'reversing', `Reversal of ${je.number}: ${je.description}`,
    targetPeriod.start_date, je.id, je.total, je.preparer_id, nowIso(), je.approver_id, nowIso(),
  );
  for (const l of all('SELECT * FROM journal_lines WHERE je_id = ?', je.id)) {
    run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,?,?,?)', id, l.account_id, l.credit, l.debit, l.memo);
  }
  audit(actorId, 'journal.reversal_created', {
    objectType: 'journal', objectId: id, entityId: je.entity_id, periodId: targetPeriod.id,
    summary: `${number} created to reverse ${je.number} on ${targetPeriod.start_date}`,
  });
  return id;
}

/** After a new period is opened, create reversals for auto-reverse entries posted in the previous period. */
export function createPendingReversals(newPeriod, actorId) {
  const prev = one('SELECT * FROM periods WHERE (year * 12 + month) = ?', newPeriod.year * 12 + newPeriod.month - 1);
  if (!prev) return 0;
  const jes = all("SELECT * FROM journal_entries WHERE period_id = ? AND status = 'posted' AND auto_reverse = 1", prev.id);
  return jes.filter((je) => createReversal(je, newPeriod, actorId)).length;
}
