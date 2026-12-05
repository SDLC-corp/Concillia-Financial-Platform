import { r2, daysBetween, parseDate, addDays, toIso } from './util.js';

const norm = (s) => (s || '').trim().toLowerCase();
const refMatch = (a, b) => !!norm(a.reference) && norm(a.reference) === norm(b.reference);
const cpMatch = (a, b) => !!norm(a.counterparty) && norm(a.counterparty) === norm(b.counterparty);
const dateGap = (a, b) => Math.abs(daysBetween(a.txn_date, b.txn_date));
const sum = (xs) => r2(xs.reduce((s, x) => s + x.amount, 0));

function score({ amountDiff, dateDiff, ref, counterparty, lineCount }) {
  let s = 1;
  if (amountDiff > 0) s -= 0.08 + Math.min(0.12, amountDiff / 100);
  s -= Math.min(0.15, dateDiff * 0.03);
  if (!ref) s -= 0.06;
  if (!ref && counterparty) s += 0.02;
  if (lineCount > 2) s -= 0.03 * (lineCount - 2);
  return Math.max(0.5, Math.min(1, r2(s)));
}

function describe({ amountDiff, amountTol, dateDiff, ref, refText, counterparty, pattern, bankCount, glCount, total }) {
  const reasons = [];
  if (pattern !== '1:1') reasons.push(`${bankCount} bank line(s) ↔ ${glCount} GL line(s) sum to ${total.toFixed(2)}`);
  reasons.push(amountDiff === 0 ? 'Amount matches exactly' : `Amount differs by ${amountDiff.toFixed(2)} (tolerance ${amountTol.toFixed(2)})`);
  reasons.push(dateDiff === 0 ? 'Same date' : `Dates ${dateDiff} day(s) apart`);
  if (ref) reasons.push(`Reference matches (${refText})`);
  else reasons.push('No matching reference');
  if (counterparty) reasons.push('Counterparty matches');
  return reasons;
}

function* combinations(items, size, start = 0, acc = []) {
  if (acc.length === size) {
    yield acc;
    return;
  }
  for (let i = start; i < items.length; i++) yield* combinations(items, size, i + 1, [...acc, items[i]]);
}

/**
 * Rule-based matcher for one account and period.
 * Passes, in order: exact 1:1, 1:1 within tolerance, 1:many, many:1.
 * Returns proposed groups: { bankIds, glIds, status: 'auto'|'review', pattern, confidence, reasons }.
 * Nothing here writes to the database.
 */
export function runAutoMatch({ bank, gl, amountTol = 0, dateTol = 3 }) {
  const usedB = new Set();
  const usedG = new Set();
  const groups = [];
  const freeB = () => bank.filter((t) => !usedB.has(t.id));
  const freeG = () => gl.filter((t) => !usedG.has(t.id));

  const add = (bs, gs, pattern) => {
    bs.forEach((t) => usedB.add(t.id));
    gs.forEach((t) => usedG.add(t.id));
    const amountDiff = Math.abs(r2(sum(bs) - sum(gs)));
    const dateDiff = Math.max(...bs.flatMap((b) => gs.map((g) => dateGap(b, g))));
    const ref = bs.some((b) => gs.some((g) => refMatch(b, g))) ||
      (pattern !== '1:1' && bs.concat(gs).every((t) => norm(t.reference)) &&
        new Set(bs.concat(gs).map((t) => norm(t.reference).split('-').slice(0, 2).join('-'))).size === 1);
    const counterparty = bs.some((b) => gs.some((g) => cpMatch(b, g)));
    const lineCount = bs.length + gs.length;
    const confidence = score({ amountDiff, dateDiff, ref, counterparty, lineCount });
    const status = amountDiff === 0 && confidence >= 0.9 ? 'auto' : 'review';
    groups.push({
      bankIds: bs.map((t) => t.id),
      glIds: gs.map((t) => t.id),
      pattern,
      status,
      confidence,
      reasons: describe({
        amountDiff, amountTol, dateDiff, ref, refText: bs[0].reference || gs[0].reference, counterparty,
        pattern, bankCount: bs.length, glCount: gs.length, total: sum(bs),
      }),
    });
  };

  const best = (cands, b) =>
    cands.sort((x, y) => refMatch(y, b) - refMatch(x, b) || dateGap(x, b) - dateGap(y, b))[0];

  // Pass 1: exact amount 1:1
  for (const b of freeB()) {
    const cands = freeG().filter((g) => r2(g.amount) === r2(b.amount) && dateGap(b, g) <= dateTol);
    if (cands.length) add([b], [best(cands, b)], '1:1');
  }
  // Pass 2: 1:1 within amount tolerance
  if (amountTol > 0) {
    for (const b of freeB()) {
      const cands = freeG().filter(
        (g) => Math.sign(g.amount) === Math.sign(b.amount) && Math.abs(r2(g.amount - b.amount)) <= amountTol && dateGap(b, g) <= dateTol,
      );
      if (cands.length) {
        cands.sort((x, y) => refMatch(y, b) - refMatch(x, b) || Math.abs(x.amount - b.amount) - Math.abs(y.amount - b.amount));
        add([b], [cands[0]], '1:1');
      }
    }
  }
  // Pass 3 & 4: one-to-many and many-to-one (batch deposits, split payments)
  const subsetMatch = (single, pool, singleIsBank) => {
    const window = dateTol + 2;
    const cands = pool
      .filter((t) => Math.sign(t.amount) === Math.sign(single.amount) && Math.abs(t.amount) < Math.abs(single.amount) && dateGap(single, t) <= window)
      .slice(0, 14);
    for (let size = 2; size <= 4; size++) {
      for (const combo of combinations(cands, size)) {
        if (Math.abs(r2(sum(combo) - single.amount)) <= amountTol) {
          if (singleIsBank) add([single], combo, '1:many');
          else add(combo, [single], 'many:1');
          return true;
        }
      }
    }
    return false;
  };
  for (const b of freeB()) subsetMatch(b, freeG(), true);
  for (const g of freeG()) subsetMatch(g, freeB(), false);

  return groups;
}

/**
 * Classifies an unmatched line.
 * GL lines dated in the last few days of the period are timing items (deposits in transit, outstanding checks).
 * Older GL lines and all bank-only lines are exceptions.
 */
export function classifyUnmatched(txn, periodEnd, timingWindowDays = 4) {
  if (txn.source === 'gl') {
    const cutoff = toIso(addDays(parseDate(periodEnd), -timingWindowDays));
    return txn.txn_date >= cutoff ? 'timing' : 'exception';
  }
  return 'exception';
}

/**
 * Bank reconciliation proof.
 * Adjusted bank = bank balance + deposits in transit − outstanding payments.
 * Adjusted book = book balance + bank-only items + tolerance differences on matched groups.
 */
export function computeProof({ bankBalance, bookBalance, bankTxns, glTxns, groups }) {
  const unmatchedGl = glTxns.filter((t) => !t.match_group_id);
  const unmatchedBank = bankTxns.filter((t) => !t.match_group_id);
  const depositsInTransit = r2(unmatchedGl.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0));
  const outstandingPayments = r2(-unmatchedGl.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0));
  const bankOnly = r2(unmatchedBank.reduce((s, t) => s + t.amount, 0));
  let toleranceDiffs = 0;
  for (const g of groups) {
    const b = bankTxns.filter((t) => t.match_group_id === g.id).reduce((s, t) => s + t.amount, 0);
    const l = glTxns.filter((t) => t.match_group_id === g.id).reduce((s, t) => s + t.amount, 0);
    toleranceDiffs += b - l;
  }
  toleranceDiffs = r2(toleranceDiffs);
  const adjustedBank = r2(bankBalance + depositsInTransit - outstandingPayments);
  const adjustedBook = r2(bookBalance + bankOnly + toleranceDiffs);
  return {
    bankBalance: r2(bankBalance),
    depositsInTransit,
    outstandingPayments,
    adjustedBank,
    bookBalance: r2(bookBalance),
    bankOnly,
    toleranceDiffs,
    adjustedBook,
    difference: r2(adjustedBank - adjustedBook),
  };
}
