import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAutoMatch, computeProof, classifyUnmatched } from '../src/matchEngine.js';
import { workdayDate, businessDaysBetween, parseCsv, parseAmount } from '../src/util.js';

let id = 0;
const t = (source, txn_date, amount, reference = null, counterparty = null) => ({ id: ++id, source, txn_date, amount, reference, counterparty });

test('exact 1:1 matches are auto-matched with full confidence', () => {
  const bank = [t('bank', '2026-11-02', 100, 'A1', 'X')];
  const gl = [t('gl', '2026-11-02', 100, 'A1', 'X')];
  const [g] = runAutoMatch({ bank, gl });
  assert.equal(g.status, 'auto');
  assert.equal(g.pattern, '1:1');
  assert.equal(g.confidence, 1);
});

test('amount differences only match when within tolerance, and always need review', () => {
  const bank = [t('bank', '2026-11-13', -15008.5, 'W1')];
  const gl = [t('gl', '2026-11-13', -15000, 'W1')];
  assert.equal(runAutoMatch({ bank, gl, amountTol: 0 }).length, 0);
  assert.equal(runAutoMatch({ bank, gl, amountTol: 1 }).length, 0);
  const [g] = runAutoMatch({ bank, gl, amountTol: 10 });
  assert.equal(g.status, 'review');
});

test('dates outside the window do not match', () => {
  const bank = [t('bank', '2026-11-20', 50, 'R')];
  const gl = [t('gl', '2026-11-10', 50, 'R')];
  assert.equal(runAutoMatch({ bank, gl, dateTol: 3 }).length, 0);
});

test('one-to-many: a deposit batch matches several receipts', () => {
  const bank = [t('bank', '2026-11-26', 12450, 'DEP')];
  const gl = [t('gl', '2026-11-25', 5200), t('gl', '2026-11-25', 4150), t('gl', '2026-11-26', 3100), t('gl', '2026-11-26', 999)];
  const [g] = runAutoMatch({ bank, gl });
  assert.equal(g.pattern, '1:many');
  assert.equal(g.glIds.length, 3);
});

test('many-to-one: split payments settle one invoice', () => {
  const bank = [t('bank', '2026-11-14', -5000, 'INV-1-A'), t('bank', '2026-11-15', -3000, 'INV-1-B')];
  const gl = [t('gl', '2026-11-14', -8000, 'INV-1')];
  const [g] = runAutoMatch({ bank, gl });
  assert.equal(g.pattern, 'many:1');
  assert.equal(g.bankIds.length, 2);
});

test('bank proof difference is zero when opening balances agree', () => {
  const bank = [{ ...t('bank', '2026-11-02', 100), match_group_id: 1 }, { ...t('bank', '2026-11-30', -45), match_group_id: null }];
  const gl = [{ ...t('gl', '2026-11-02', 100), match_group_id: 1 }, { ...t('gl', '2026-11-29', 3200), match_group_id: null }];
  const proof = computeProof({ bankBalance: 1000 + 55, bookBalance: 1000 + 3300, bankTxns: bank, glTxns: gl, groups: [{ id: 1 }] });
  assert.equal(proof.difference, 0);
  assert.equal(proof.depositsInTransit, 3200);
  assert.equal(proof.bankOnly, -45);
});

test('unmatched GL lines near period end are timing items; older ones are exceptions', () => {
  assert.equal(classifyUnmatched({ source: 'gl', txn_date: '2026-11-28' }, '2026-11-30'), 'timing');
  assert.equal(classifyUnmatched({ source: 'gl', txn_date: '2026-11-09' }, '2026-11-30'), 'exception');
  assert.equal(classifyUnmatched({ source: 'bank', txn_date: '2026-11-30' }, '2026-11-30'), 'exception');
});

test('workday offsets skip weekends', () => {
  // 2026-11-30 is a Monday
  assert.equal(workdayDate('2026-11-30', 1), '2026-12-01');
  assert.equal(workdayDate('2026-11-30', 5), '2026-12-07');
  assert.equal(workdayDate('2026-11-30', -1), '2026-11-30');
  assert.equal(workdayDate('2026-11-30', -2), '2026-11-27');
  // 2026-10-31 is a Saturday: WD-1 is Friday the 30th
  assert.equal(workdayDate('2026-10-31', -1), '2026-10-30');
  assert.equal(businessDaysBetween('2026-11-30', '2026-12-07'), 5);
});

test('CSV parsing handles quotes, BOM and accounting negatives', () => {
  const rows = parseCsv('﻿Date,Amount,Description\r\n2026-11-01,"(1,234.50)","Fee, monthly"\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].description, 'Fee, monthly');
  assert.equal(parseAmount(rows[0].amount), -1234.5);
});
