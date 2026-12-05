/**
 * Demo data modelled on the sample data shown on the Concillia product page:
 * a four-entity group, a close in progress, bank matching for operating cash, journals and certified recs.
 * The open period is always the month before today, so the demo stays current.
 */
import { one, all, run, tx } from './db.js';
import { hashPassword } from './auth.js';
import { audit } from './audit.js';
import { generateCloseTasks, generateReconciliations } from './closeService.js';
import { r2, todayIso, monthBounds, periodLabel, parseDate, addDays, toIso } from './util.js';

const DEMO_PASSWORD = 'demo1234';

export function seedDatabase() {
  tx(() => seed());
}

function seed() {
  const events = [];
  const ev = (ts, actorId, action, opts) => events.push({ ts, actorId, action, opts });

  // ---------- users ----------
  const pw = hashPassword(DEMO_PASSWORD);
  const U = {};
  const users = [
    ['admin', 'Alex Morgan', 'admin@concillia.demo', 'admin', 'Finance Systems Administrator'],
    ['cfo', 'Dana Whitfield', 'cfo@concillia.demo', 'cfo', 'Chief Financial Officer'],
    ['controller', 'Priya Raman', 'controller@concillia.demo', 'controller', 'Group Controller'],
    ['sam', 'Sam Ortiz', 'preparer@concillia.demo', 'preparer', 'Senior Accountant, US'],
    ['leah', 'Leah Chen', 'preparer2@concillia.demo', 'preparer', 'Senior Accountant, International'],
    ['marcus', 'Marcus Bell', 'reviewer@concillia.demo', 'reviewer', 'Accounting Manager'],
    ['nina', 'Nina Kowalski', 'approver@concillia.demo', 'approver', 'Assistant Controller'],
    ['erin', 'Erin Walsh', 'auditor@concillia.demo', 'auditor', 'External Auditor'],
  ];
  for (const [key, name, email, role, title] of users) {
    U[key] = run('INSERT INTO users (name, email, password_hash, role, title) VALUES (?,?,?,?,?)', name, email, pw, role, title).id;
  }

  // ---------- entities ----------
  const E = {};
  E.HOLD = run("INSERT INTO entities (code, name, currency, parent_id, ownership_pct, owner_id) VALUES ('HOLD','Holdings Inc.','USD',NULL,100,?)", U.sam).id;
  E.USOP = run("INSERT INTO entities (code, name, currency, parent_id, ownership_pct, owner_id) VALUES ('USOP','US Operations','USD',?,100,?)", E.HOLD, U.sam).id;
  E.UKSV = run("INSERT INTO entities (code, name, currency, parent_id, ownership_pct, owner_id) VALUES ('UKSV','UK Services Ltd','GBP',?,100,?)", E.HOLD, U.leah).id;
  E.EUDS = run("INSERT INTO entities (code, name, currency, parent_id, ownership_pct, owner_id) VALUES ('EUDS','EU Distribution','EUR',?,80,?)", E.HOLD, U.leah).id;

  for (const e of [E.HOLD, E.USOP]) run('INSERT INTO user_entities VALUES (?,?)', U.sam, e);
  for (const e of [E.UKSV, E.EUDS]) run('INSERT INTO user_entities VALUES (?,?)', U.leah, e);
  for (const e of [E.HOLD, E.USOP]) run('INSERT INTO user_entities VALUES (?,?)', U.erin, e);

  // ---------- accounts ----------
  const A = {};
  const acct = (key, entity, number, name, type, risk, frequency, owner, extra = {}) => {
    A[key] = run(
      `INSERT INTO accounts (entity_id, number, name, type, risk, frequency, materiality, tolerance, owner_id, is_bank, recon_required)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      E[entity], number, name, type, risk, frequency, extra.materiality ?? 5000, extra.tolerance ?? 1, owner,
      extra.bank ? 1 : 0, extra.recon === false ? 0 : 1,
    ).id;
  };
  acct('us_cash', 'USOP', '1010', 'Operating Cash', 'asset', 'high', 'monthly', U.sam, { bank: true, tolerance: 0.01 });
  acct('us_ar', 'USOP', '1200', 'Patient Receivables', 'asset', 'high', 'monthly', U.sam, { materiality: 25000 });
  acct('us_prepaid', 'USOP', '1300', 'Prepaid Expenses', 'asset', 'medium', 'monthly', U.sam);
  acct('us_fa', 'USOP', '1500', 'Fixed Assets, net', 'asset', 'low', 'quarterly', U.sam, { materiality: 50000 });
  acct('us_icr', 'USOP', '1810', 'Intercompany Receivable – HOLD', 'asset', 'medium', 'monthly', U.sam);
  acct('us_ap', 'USOP', '2000', 'Accounts Payable', 'liability', 'high', 'monthly', U.sam, { materiality: 10000 });
  acct('us_accr', 'USOP', '2100', 'Accrued Liabilities', 'liability', 'high', 'monthly', U.sam);
  acct('us_payroll', 'USOP', '2400', 'Accrued Payroll', 'liability', 'medium', 'monthly', U.sam);
  acct('us_sal', 'USOP', '6000', 'Salaries & Wages', 'expense', 'low', 'monthly', U.sam, { recon: false });
  acct('us_util', 'USOP', '6100', 'Utilities', 'expense', 'low', 'monthly', U.sam, { recon: false });
  acct('us_bonus', 'USOP', '6200', 'Bonus Expense', 'expense', 'low', 'monthly', U.sam, { recon: false });
  acct('us_dep', 'USOP', '6500', 'Depreciation Expense', 'expense', 'low', 'monthly', U.sam, { recon: false });
  acct('ho_cash', 'HOLD', '1010', 'Operating Cash', 'asset', 'high', 'monthly', U.sam, { bank: true, tolerance: 0.01 });
  acct('ho_inv', 'HOLD', '1900', 'Investment in Subsidiaries', 'asset', 'low', 'quarterly', U.sam, { materiality: 100000 });
  acct('ho_icp', 'HOLD', '2810', 'Intercompany Payable – USOP', 'liability', 'medium', 'monthly', U.sam);
  acct('ho_eq', 'HOLD', '3000', 'Share Capital', 'equity', 'low', 'annual', U.sam);
  acct('uk_cash', 'UKSV', '1010', 'Operating Cash (GBP)', 'asset', 'high', 'monthly', U.leah, { bank: true, tolerance: 0.01 });
  acct('uk_ar', 'UKSV', '1200', 'Accounts Receivable', 'asset', 'medium', 'monthly', U.leah);
  acct('uk_prepaid', 'UKSV', '1300', 'Prepaid Insurance', 'asset', 'low', 'monthly', U.leah);
  acct('uk_ap', 'UKSV', '2000', 'Accounts Payable', 'liability', 'medium', 'monthly', U.leah);
  acct('uk_accr', 'UKSV', '2100', 'Accrued Liabilities', 'liability', 'medium', 'monthly', U.leah);
  acct('uk_ins', 'UKSV', '6300', 'Insurance Expense', 'expense', 'low', 'monthly', U.leah, { recon: false });
  acct('eu_cash', 'EUDS', '1010', 'Operating Cash (EUR)', 'asset', 'high', 'monthly', U.leah, { bank: true, tolerance: 0.01 });
  acct('eu_ar', 'EUDS', '1200', 'Accounts Receivable', 'asset', 'medium', 'monthly', U.leah);
  acct('eu_inv', 'EUDS', '1400', 'Inventory', 'asset', 'high', 'monthly', U.leah, { materiality: 2500 });
  acct('eu_ap', 'EUDS', '2000', 'Accounts Payable', 'liability', 'medium', 'monthly', U.leah);

  for (const k of ['us_cash', 'ho_cash', 'uk_cash', 'eu_cash']) run('INSERT INTO match_rules (account_id, amount_tol, date_tol_days) VALUES (?,0,3)', A[k]);

  // ---------- periods ----------
  const today = parseDate(todayIso());
  let y = today.getUTCFullYear();
  let m = today.getUTCMonth(); // previous month, 1-based
  if (m === 0) { m = 12; y -= 1; }
  const openYM = y * 12 + (m - 1);
  const history = [11, 10, 9, 8, 7, 6]; // days to close, oldest first (matches the page's trend)
  const P = {};
  for (let i = 6; i >= 0; i--) {
    const ym = openYM - i;
    const py = Math.floor(ym / 12);
    const pm = (ym % 12) + 1;
    const { start_date, end_date } = monthBounds(py, pm);
    const locked = i > 0;
    const days = locked ? history[6 - i] : null;
    const lockedAt = locked ? toIso(addDays(parseDate(end_date), Math.round(days * 1.4))) + 'T17:30:00.000Z' : null;
    P[i] = run(
      'INSERT INTO periods (label, year, month, start_date, end_date, status, locked_by, locked_at, days_to_close) VALUES (?,?,?,?,?,?,?,?,?)',
      periodLabel(py, pm), py, pm, start_date, end_date, locked ? 'locked' : 'open', locked ? U.cfo : null, lockedAt, days,
    ).id;
    if (locked) ev(lockedAt, U.cfo, 'period.locked', { objectType: 'period', objectId: P[i], periodId: P[i], summary: `${periodLabel(py, pm)} certified and locked (${days} days to close)` });
  }
  const period = one('SELECT * FROM periods WHERE id = ?', P[0]);
  const prevPeriodId = P[1];
  run('INSERT INTO user_periods VALUES (?,?)', U.erin, P[0]);
  run('INSERT INTO user_periods VALUES (?,?)', U.erin, P[1]);

  const MM = String(period.month).padStart(2, '0');
  const d = (day) => `${period.year}-${MM}-${String(day).padStart(2, '0')}`;
  const endDay = Number(period.end_date.slice(8));
  const stamp = (iso, hh = 15) => `${iso}T${String(hh).padStart(2, '0')}:${String((iso.charCodeAt(9) * 7) % 60).padStart(2, '0')}:00.000Z`;
  const t = todayIso();

  // ---------- close template ----------
  const tpl = run("INSERT INTO close_templates (name) VALUES ('Standard month-end close')").id;
  const TT = {};
  const ttask = (key, name, category, wd, deps = [], scope = 'entity', owner = null) => {
    TT[key] = run(
      'INSERT INTO template_tasks (template_id, name, category, scope, owner_id, wd_offset, depends_on) VALUES (?,?,?,?,?,?,?)',
      tpl, name, category, scope, owner, wd, JSON.stringify(deps.map((k) => TT[k])),
    ).id;
  };
  ttask('cutoff', 'Confirm AP/AR subledger cut-off', 'Pre-close', -2);
  ttask('payroll', 'Post payroll accrual', 'Journals', -1, ['cutoff']);
  ttask('bankimp', 'Import bank statements', 'Cash', 1);
  ttask('bankrec', 'Bank reconciliation – operating cash', 'Reconciliations', 1, ['bankimp']);
  ttask('accruals', 'Post accruals & prepaid amortization', 'Journals', 2, ['payroll']);
  ttask('dep', 'Depreciation run & fixed asset roll-forward', 'Journals', 2);
  ttask('ic', 'Intercompany balance confirmation', 'Intercompany', 3, ['accruals']);
  ttask('bsrecs', 'Balance sheet reconciliations', 'Reconciliations', 4, ['bankrec', 'accruals', 'dep']);
  ttask('tb', 'Entity trial balance review', 'Review', 5, ['ic', 'bsrecs']);
  ttask('elim', 'Intercompany eliminations', 'Consolidation', 6, ['ic'], 'group', U.controller);
  ttask('consol', 'Consolidated financial statements', 'Reporting', 7, ['tb', 'elim'], 'group', U.controller);
  ttask('signoff', 'CFO close sign-off', 'Sign-off', 7, ['consol'], 'group', U.cfo);

  generateCloseTasks(period.id);
  generateReconciliations(period.id);

  // Progress the close relative to today: earlier tasks done, two deliberately late.
  const tasks = all('SELECT t.*, e.code FROM close_tasks t JOIN entities e ON e.id = t.entity_id WHERE period_id = ? ORDER BY wd_offset, id', period.id);
  const lateKeys = new Set([`${TT.ic}:EUDS`, `${TT.bsrecs}:USOP`]);
  const status = new Map();
  for (const task of tasks) {
    const deps = JSON.parse(task.depends_on);
    const depsDone = deps.every((id) => status.get(id) === 'done');
    const late = lateKeys.has(`${task.template_task_id}:${task.code}`);
    let s = 'not_started';
    if (depsDone && task.due_date < t && !late) s = 'done';
    else if (depsDone && (late || task.due_date <= toIso(addDays(parseDate(t), 2)))) s = 'in_progress';
    status.set(task.id, s);
    if (s === 'done') {
      const doneAt = stamp(task.due_date, 14);
      const signer = task.owner_id === U.controller ? U.cfo : U.controller;
      const signed = task.due_date < toIso(addDays(parseDate(t), -1));
      run(
        "UPDATE close_tasks SET status = 'done', completed_by = ?, completed_at = ?, signed_off_by = ?, signed_off_at = ? WHERE id = ?",
        task.owner_id, doneAt, signed ? signer : null, signed ? stamp(task.due_date, 17) : null, task.id,
      );
      ev(doneAt, task.owner_id, 'task.status', { objectType: 'task', objectId: task.id, entityId: task.entity_id, periodId: period.id, summary: `"${task.name}" in progress → done` });
      if (signed) ev(stamp(task.due_date, 17), signer, 'task.signoff', { objectType: 'task', objectId: task.id, entityId: task.entity_id, periodId: period.id, summary: `Signed off "${task.name}"` });
    } else if (s === 'in_progress') {
      run("UPDATE close_tasks SET status = 'in_progress' WHERE id = ?", task.id);
    }
  }
  run("UPDATE close_tasks SET notes = 'Waiting on HOLD to confirm the €1,860 difference on the intercompany balance.' WHERE template_task_id = ? AND entity_id = ? AND period_id = ?", TT.ic, E.EUDS, period.id);

  // ---------- bank transactions: USOP operating cash ----------
  const OPENING = 1250000;
  const both = [
    // [glDay, bankDay, amount, reference, counterparty, description, bankRef?, bankAmount?]
    [2, 2, 48250.0, 'ERA-77812', 'CMS Medicare', 'Medicare remittance'],
    [3, 3, -12480.0, 'EFTPS-1103', 'IRS', 'Payroll tax deposit'],
    [4, 5, 23115.4, 'ERA-77840', 'BlueShield', 'BlueShield remittance'],
    [5, 6, -6240.0, 'CHK-20411', 'Medline', 'Medical supplies'],
    [6, 6, -18900.0, 'ACH-5521', 'Parkview Realty', 'Clinic lease payment'],
    [8, 9, 31770.25, 'ERA-77903', 'Aetna', 'Aetna remittance'],
    [9, 9, -4315.8, 'ACH-5530', 'City Power & Light', 'Utilities'],
    [10, 10, -142600.0, 'PR-1110', 'ADP', 'Payroll net pay'],
    [11, 12, 9880.0, 'STL-1111', 'Stripe', 'Patient card payments'],
    [12, 13, -2145.0, 'CHK-20418', 'Quest Diagnostics', 'Lab services'],
    [15, 15, 56402.1, 'ERA-78011', 'State Medicaid', 'Medicaid remittance'],
    [16, 16, -7760.0, 'ACH-5544', 'Northwind IT', 'IT managed services'],
    [17, 18, 12040.0, 'STL-1117', 'Stripe', 'Patient card payments'],
    [18, 18, -3980.0, 'ACH-5551', 'Hartwell Insurance', 'Insurance premium'],
    [19, 19, -25000.0, 'IC-1119', 'Holdings Inc.', 'Intercompany funding to HOLD'],
    [22, 22, 27315.0, 'ERA-78102', 'UnitedHealth', 'UnitedHealth remittance'],
    [23, 24, -9412.65, 'CHK-20431', 'McKesson', 'Pharmacy supplies'],
    [24, 24, -142950.0, 'PR-1124', 'ADP', 'Payroll net pay'],
    [25, 27, 4600.0, 'LBX-1125', 'Lockbox', 'Patient payments – lockbox', null],
    [13, 13, -15000.0, 'WIR-1113', 'Imaging Partners', 'Wire to equipment vendor', 'WIR-1113', -15008.5],
    [20, 21, 18220.0, 'ERA-78090', 'Cigna', 'Cigna remittance', 'ERA-78090', 18219.4],
  ];
  const txn = (source, day, amount, reference, counterparty, description) =>
    run(
      'INSERT INTO transactions (account_id, period_id, source, txn_date, amount, reference, counterparty, description) VALUES (?,?,?,?,?,?,?,?)',
      A.us_cash, period.id, source, typeof day === 'string' ? day : d(day), amount, reference, counterparty, description,
    );
  let glSum = 0;
  let bankSum = 0;
  for (const row of both) {
    const [gd, bd, amt, ref, cp, desc] = row;
    const bankRef = row.length > 6 ? row[6] : ref;
    const bankAmt = row.length > 7 ? row[7] : amt;
    txn('gl', gd, amt, ref, cp, desc);
    txn('bank', bd, bankAmt, bankRef, row.length > 6 && bankRef === null ? null : cp, desc.toUpperCase());
    glSum += amt;
    bankSum += bankAmt;
  }
  // one-to-many: a deposit batch on the bank side, three receipts in the GL
  txn('bank', 26, 12450.0, 'DEP-1126', null, 'DEPOSIT BATCH');
  txn('gl', 25, 5200.0, 'RCPT-3301', 'Harbor Clinic', 'Receipt – Harbor Clinic');
  txn('gl', 25, 4150.0, 'RCPT-3302', 'Lakeside Group', 'Receipt – Lakeside Group');
  txn('gl', 26, 3100.0, 'RCPT-3303', 'Dr. A. Patel', 'Receipt – Dr. A. Patel');
  // many-to-one: one invoice settled by two bank debits
  txn('gl', 14, -8000.0, 'INV-7781', 'Coastal Imaging', 'Payment – Coastal Imaging inv 7781');
  txn('bank', 14, -5000.0, 'INV-7781-A', 'Coastal Imaging', 'COASTAL IMAGING PART 1');
  txn('bank', 15, -3000.0, 'INV-7781-B', 'Coastal Imaging', 'COASTAL IMAGING PART 2');
  // bank-only and GL-only items
  txn('bank', d(endDay), -45.0, 'FEE', 'Bank', 'MONTHLY SERVICE FEE');
  txn('bank', d(endDay), 12.37, 'INT', 'Bank', 'INTEREST EARNED');
  txn('gl', d(endDay - 1), 3200.0, 'RCPT-3310', 'Riverside Health', 'Deposit – Riverside Health');
  txn('gl', d(endDay - 2), -1875.5, 'CHK-20440', 'Allied Linen', 'Check 20440 – Allied Linen');
  txn('gl', 9, -640.0, 'REF-55102', 'Patient 55102', 'Patient refund 55102');
  glSum += 5200 + 4150 + 3100 - 8000 + 3200 - 1875.5 - 640;
  bankSum += 12450 - 5000 - 3000 - 45 + 12.37;
  const usCashGl = r2(OPENING + glSum);
  const usCashBank = r2(OPENING + bankSum);
  ev(stamp(d(endDay), 9), U.sam, 'matching.import', { objectType: 'account', objectId: A.us_cash, entityId: E.USOP, periodId: period.id, summary: '1010: imported bank statement and GL lines' });

  // ---------- reconciliations ----------
  const recon = (key) => one('SELECT * FROM reconciliations WHERE account_id = ? AND period_id = ?', A[key], period.id);
  const setRecon = (key, gl, src, st, opts = {}) => {
    const rec = recon(key);
    if (!rec) return null;
    const a = one('SELECT * FROM accounts WHERE id = ?', A[key]);
    const base = period.end_date;
    const prepAt = stamp(toIso(addDays(parseDate(base), 2)), 11);
    const revAt = stamp(toIso(addDays(parseDate(base), 3)), 13);
    const appAt = stamp(toIso(addDays(parseDate(base), 4)), 10);
    const prepared = ['prepared', 'reviewed', 'certified'].includes(st);
    const reviewed = ['reviewed', 'certified'].includes(st);
    const certified = st === 'certified';
    const preparer = a.owner_id;
    run(
      `UPDATE reconciliations SET gl_balance = ?, source_balance = ?, status = ?, explanation = ?,
         preparer_id = ?, prepared_at = ?, reviewer_id = ?, reviewed_at = ?, approver_id = ?, approved_at = ? WHERE id = ?`,
      gl, src, st, opts.explanation || null,
      prepared ? preparer : null, prepared ? prepAt : null,
      reviewed ? U.marcus : null, reviewed ? revAt : null,
      certified ? U.nina : null, certified ? appAt : null, rec.id,
    );
    for (const it of opts.items || []) {
      run('INSERT INTO recon_items (recon_id, description, amount, type, item_date, created_by) VALUES (?,?,?,?,?,?)', rec.id, it[0], it[1], it[2], it[3] || null, preparer);
    }
    const scope = { objectType: 'recon', objectId: rec.id, entityId: a.entity_id, periodId: period.id };
    const label = `${a.number} ${a.name}`;
    if (st !== 'not_started') ev(stamp(toIso(addDays(parseDate(base), 1)), 10), preparer, 'recon.balances', { ...scope, summary: `${label}: Balances loaded from ERP` });
    if (prepared) ev(prepAt, preparer, 'recon.prepared', { ...scope, summary: `${label}: Prepared and submitted for review` });
    if (reviewed) ev(revAt, U.marcus, 'recon.reviewed', { ...scope, summary: `${label}: Reviewed` });
    if (certified) ev(appAt, U.nina, 'recon.certified', { ...scope, summary: `${label}: Approved and certified` });
    if (st === 'rejected' && opts.rejectReason) {
      run("INSERT INTO comments (owner_type, owner_id, user_id, body, created_at) VALUES ('recon', ?, ?, ?, ?)", rec.id, U.marcus, `Sent back: ${opts.rejectReason}`, revAt.replace('T', ' ').slice(0, 19));
      ev(revAt, U.marcus, 'recon.rejected', { ...scope, summary: `${label}: Sent back to preparer: ${opts.rejectReason}` });
    }
    return rec.id;
  };

  setRecon('us_cash', usCashGl, usCashBank, 'in_progress');
  setRecon('us_ar', 2486310.55, 2486310.55, 'certified');
  setRecon('us_prepaid', 184200.0, 181950.0, 'prepared', { items: [['Insurance prepaid amortization not yet posted', 2250.0, 'timing', d(endDay)]] });
  setRecon('us_fa', 3920400.0, 3920400.0, 'not_started');
  setRecon('us_icr', 425000.0, 425000.0, 'reviewed');
  setRecon('us_ap', -612480.2, -598230.2, 'in_progress');
  setRecon('us_accr', -238900.0, -238900.0, 'not_started');
  setRecon('us_payroll', -312450.0, -309800.0, 'rejected', {
    items: [['Bonus true-up', -2650.0, 'adjustment']],
    explanation: 'Difference is the Q4 bonus true-up.',
    rejectReason: 'Attach the bonus calculation from HR before resubmitting.',
  });
  setRecon('ho_cash', 2104500.0, 2104500.0, 'certified');
  setRecon('ho_icp', -425000.0, -425000.0, 'certified');
  setRecon('uk_cash', 384120.4, 384120.4, 'prepared');
  setRecon('uk_ar', 512880.0, 509240.0, 'in_progress', { items: [['Customer receipts in transit', 3640.0, 'timing', d(endDay)]] });
  setRecon('uk_prepaid', 48000.0, 48000.0, 'certified');
  setRecon('uk_ap', -201400.0, -201400.0, 'not_started');
  setRecon('uk_accr', -96250.0, -96250.0, 'certified');
  setRecon('eu_cash', 276540.1, 278400.1, 'in_progress');
  setRecon('eu_ar', 341900.0, 341900.0, 'prepared');
  setRecon('eu_inv', 1042300.0, 1038900.0, 'not_started');
  setRecon('eu_ap', -188300.0, -188300.0, 'certified');

  // ---------- journals ----------
  const je = (num, entity, type, desc, day, status, lines, opts = {}) => {
    const total = r2(lines.reduce((s, l) => s + l[1], 0));
    const preparer = opts.preparer || U.sam;
    const reviewNeeded = type === 'adjusting' || total >= 10000;
    const sub = stamp(d(Math.min(day, endDay)), 10);
    const rev = stamp(toIso(addDays(parseDate(period.end_date), 1)), 11);
    const app = stamp(toIso(addDays(parseDate(period.end_date), 2)), 12);
    const post = stamp(toIso(addDays(parseDate(period.end_date), 2)), 15);
    const reached = (s) => ['submitted', 'reviewed', 'approved', 'posted'].indexOf(status) >= ['submitted', 'reviewed', 'approved', 'posted'].indexOf(s);
    const isReviewed = reviewNeeded && status !== 'submitted' && status !== 'draft' && status !== 'rejected';
    const id = run(
      `INSERT INTO journal_entries (entity_id, period_id, number, type, description, je_date, auto_reverse, requires_review, status, total,
         preparer_id, submitted_at, reviewer_id, reviewed_at, approver_id, approved_at, posted_by, posted_at, rejected_by, rejected_reason, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      E[entity], period.id, `JE-${MM}-${num}`, type, desc, d(Math.min(day, endDay)), opts.autoReverse ? 1 : 0, reviewNeeded ? 1 : 0, status, total,
      preparer, status !== 'draft' ? sub : null,
      isReviewed ? U.marcus : null, isReviewed ? rev : null,
      reached('approved') && status !== 'rejected' ? U.nina : null, reached('approved') && status !== 'rejected' ? app : null,
      status === 'posted' ? U.nina : null, status === 'posted' ? post : null,
      status === 'rejected' ? U.marcus : null, opts.rejectReason || null, sub.replace('T', ' ').slice(0, 19),
    ).id;
    for (const [acctKey, debit, credit, memo] of lines.flatMap((l) => [[l[0], l[1], 0, l[3]], [l[2], 0, l[1], l[3]]])) {
      run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,?,?,?)', id, A[acctKey], debit, credit, memo || null);
    }
    const scope = { objectType: 'journal', objectId: id, entityId: E[entity], periodId: period.id };
    const n = `JE-${MM}-${num}`;
    ev(sub, preparer, 'journal.created', { ...scope, summary: `${n}: Draft created: ${desc}` });
    if (status !== 'draft') ev(sub, preparer, 'journal.submitted', { ...scope, summary: `${n}: Submitted (${total.toFixed(2)})` });
    if (isReviewed) ev(rev, U.marcus, 'journal.reviewed', { ...scope, summary: `${n}: Reviewed` });
    if (reached('approved') && status !== 'rejected') ev(app, U.nina, 'journal.approved', { ...scope, summary: `${n}: Approved` });
    if (status === 'posted') ev(post, U.nina, 'journal.posted', { ...scope, summary: `${n}: Posted to ledger` });
    if (status === 'rejected') ev(rev, U.marcus, 'journal.rejected', { ...scope, summary: `${n}: Rejected: ${opts.rejectReason}` });
    return id;
  };
  // lines: [debitAccount, amount, creditAccount, memo]
  je('0480', 'USOP', 'recurring', 'Monthly depreciation', endDay, 'posted', [['us_dep', 41200.0, 'us_fa', 'Straight-line depreciation']]);
  je('0481', 'USOP', 'accrual', 'Payroll accrual – final week', endDay, 'approved', [['us_sal', 96400.0, 'us_payroll', 'Accrued wages']], { autoReverse: true });
  je('0482', 'USOP', 'accrual', 'Accrued utilities', endDay, 'submitted', [['us_util', 12400.0, 'us_accr', 'Estimated usage, last 2 weeks']], { autoReverse: true });
  je('0483', 'UKSV', 'recurring', 'Prepaid insurance amortization', endDay, 'draft', [['uk_ins', 4000.0, 'uk_prepaid', 'Monthly amortization']], { preparer: U.leah });
  je('0484', 'USOP', 'accrual', 'Bonus accrual', endDay, 'reviewed', [['us_bonus', 18750.0, 'us_payroll', 'Annual bonus accrual']]);
  je('0485', 'USOP', 'adjusting', 'Reclass vendor credit', 20, 'rejected', [['us_ap', 3150.0, 'us_util', 'Credit memo 4471']], {
    rejectReason: 'Credit memo belongs to supplies, not utilities. Reclass to the correct expense account.',
  });

  // Prior period: a posted auto-reverse accrual so the reversal appears in this period
  const prevMM = String(one('SELECT month FROM periods WHERE id = ?', prevPeriodId).month).padStart(2, '0');
  const prevStart = one('SELECT * FROM periods WHERE id = ?', prevPeriodId);
  const prevJe = run(
    `INSERT INTO journal_entries (entity_id, period_id, number, type, description, je_date, auto_reverse, requires_review, status, total,
       preparer_id, submitted_at, reviewer_id, reviewed_at, approver_id, approved_at, posted_by, posted_at)
     VALUES (?,?,?,?,?,?,1,1,'posted',?,?,?,?,?,?,?,?,?)`,
    E.USOP, prevPeriodId, `JE-${prevMM}-0471`, 'accrual', 'Accrued utilities', prevStart.end_date, 11850.0,
    U.sam, stamp(prevStart.end_date, 10), U.marcus, stamp(prevStart.end_date, 12), U.nina, stamp(prevStart.end_date, 14), U.nina, stamp(prevStart.end_date, 16),
  ).id;
  run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,?,0,?)', prevJe, A.us_util, 11850.0, 'Estimated usage');
  run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,0,?,?)', prevJe, A.us_accr, 11850.0, 'Estimated usage');
  const revId = run(
    `INSERT INTO journal_entries (entity_id, period_id, number, type, description, je_date, auto_reverse, reversal_of, requires_review, status, total,
       preparer_id, submitted_at, approver_id, approved_at, posted_by, posted_at)
     VALUES (?,?,?,?,?,?,0,?,0,'posted',?,?,?,?,?,?,?)`,
    E.USOP, period.id, `JE-${MM}-0470`, 'reversing', `Reversal of JE-${prevMM}-0471: Accrued utilities`, period.start_date, prevJe, 11850.0,
    U.sam, stamp(period.start_date, 6), U.nina, stamp(period.start_date, 6), U.nina, stamp(period.start_date, 8),
  ).id;
  run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,?,0,?)', revId, A.us_accr, 11850.0, 'Estimated usage');
  run('INSERT INTO journal_lines (je_id, account_id, debit, credit, memo) VALUES (?,?,0,?,?)', revId, A.us_util, 11850.0, 'Estimated usage');
  ev(stamp(period.start_date, 8), U.nina, 'journal.posted', { objectType: 'journal', objectId: revId, entityId: E.USOP, periodId: period.id, summary: `JE-${MM}-0470: Auto-reversal of JE-${prevMM}-0471 posted` });

  // ---------- comments ----------
  const apRec = recon('us_ap');
  run("INSERT INTO comments (owner_type, owner_id, user_id, body) VALUES ('recon', ?, ?, ?)", apRec.id, U.sam,
    'Subledger is $14,250 lower than GL. Suspect an unposted credit memo batch from the 28th; checking with AP.');

  // ---------- audit trail (in chronological order so the hash chain reads naturally) ----------
  ev(stamp(period.start_date, 7), U.admin, 'period.created', { objectType: 'period', objectId: period.id, periodId: period.id, summary: `Opened ${period.label}: close tasks and reconciliations generated` });
  events.sort((a, b) => a.ts.localeCompare(b.ts));
  for (const e of events) audit(e.actorId, e.action, { ...e.opts, ts: e.ts });
}
