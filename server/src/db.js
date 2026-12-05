import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
export const DB_FILE = path.join(DATA_DIR, process.env.DB_NAME || 'concillia.db');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','cfo','controller','preparer','reviewer','approver','auditor')),
  title TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  parent_id INTEGER REFERENCES entities(id),
  ownership_pct REAL NOT NULL DEFAULT 100,
  owner_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS user_entities (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, entity_id)
);

CREATE TABLE IF NOT EXISTS periods (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','locked')),
  locked_by INTEGER REFERENCES users(id),
  locked_at TEXT,
  days_to_close INTEGER,
  UNIQUE (year, month)
);

CREATE TABLE IF NOT EXISTS user_periods (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_id INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, period_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reopen_requests (
  id INTEGER PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES periods(id),
  requested_by INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  number TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','revenue','expense')),
  risk TEXT NOT NULL DEFAULT 'medium' CHECK (risk IN ('high','medium','low')),
  frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly','quarterly','annual')),
  materiality REAL NOT NULL DEFAULT 5000,
  tolerance REAL NOT NULL DEFAULT 1,
  owner_id INTEGER REFERENCES users(id),
  is_bank INTEGER NOT NULL DEFAULT 0,
  recon_required INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (entity_id, number)
);

CREATE TABLE IF NOT EXISTS close_templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS template_tasks (
  id INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES close_templates(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  scope TEXT NOT NULL DEFAULT 'entity' CHECK (scope IN ('entity','group')),
  owner_id INTEGER REFERENCES users(id),
  wd_offset INTEGER NOT NULL,
  depends_on TEXT NOT NULL DEFAULT '[]',
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS close_tasks (
  id INTEGER PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES periods(id),
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  template_task_id INTEGER,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  owner_id INTEGER REFERENCES users(id),
  wd_offset INTEGER NOT NULL DEFAULT 1,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','in_progress','done')),
  depends_on TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  completed_by INTEGER REFERENCES users(id),
  completed_at TEXT,
  signed_off_by INTEGER REFERENCES users(id),
  signed_off_at TEXT
);

CREATE TABLE IF NOT EXISTS reconciliations (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  period_id INTEGER NOT NULL REFERENCES periods(id),
  gl_balance REAL NOT NULL DEFAULT 0,
  source_balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started','in_progress','prepared','reviewed','certified','rejected')),
  explanation TEXT,
  preparer_id INTEGER REFERENCES users(id),
  prepared_at TEXT,
  reviewer_id INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  approver_id INTEGER REFERENCES users(id),
  approved_at TEXT,
  UNIQUE (account_id, period_id)
);

CREATE TABLE IF NOT EXISTS recon_items (
  id INTEGER PRIMARY KEY,
  recon_id INTEGER NOT NULL REFERENCES reconciliations(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('timing','adjustment','exception')),
  item_date TEXT,
  origin TEXT NOT NULL DEFAULT 'manual',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  filename TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS match_rules (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
  amount_tol REAL NOT NULL DEFAULT 0,
  date_tol_days INTEGER NOT NULL DEFAULT 3
);

CREATE TABLE IF NOT EXISTS match_groups (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  period_id INTEGER NOT NULL REFERENCES periods(id),
  status TEXT NOT NULL CHECK (status IN ('auto','review','confirmed','unmatched')),
  pattern TEXT NOT NULL,
  method TEXT NOT NULL,
  confidence REAL,
  reasons TEXT NOT NULL DEFAULT '[]',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_by INTEGER REFERENCES users(id),
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  period_id INTEGER NOT NULL REFERENCES periods(id),
  source TEXT NOT NULL CHECK (source IN ('bank','gl')),
  txn_date TEXT NOT NULL,
  amount REAL NOT NULL,
  reference TEXT,
  counterparty TEXT,
  description TEXT,
  match_group_id INTEGER REFERENCES match_groups(id)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  period_id INTEGER NOT NULL REFERENCES periods(id),
  number TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'standard'
    CHECK (type IN ('standard','recurring','accrual','reversing','adjusting')),
  description TEXT NOT NULL,
  je_date TEXT NOT NULL,
  auto_reverse INTEGER NOT NULL DEFAULT 0,
  reversal_of INTEGER REFERENCES journal_entries(id),
  requires_review INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','reviewed','approved','posted','rejected')),
  total REAL NOT NULL DEFAULT 0,
  preparer_id INTEGER REFERENCES users(id),
  submitted_at TEXT,
  reviewer_id INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  approver_id INTEGER REFERENCES users(id),
  approved_at TEXT,
  posted_by INTEGER REFERENCES users(id),
  posted_at TEXT,
  rejected_by INTEGER REFERENCES users(id),
  rejected_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id INTEGER PRIMARY KEY,
  je_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  memo TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor_id INTEGER,
  action TEXT NOT NULL,
  object_type TEXT,
  object_id INTEGER,
  entity_id INTEGER,
  period_id INTEGER,
  summary TEXT,
  details TEXT,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE INDEX IF NOT EXISTS idx_tasks_period ON close_tasks(period_id);
CREATE INDEX IF NOT EXISTS idx_recons_period ON reconciliations(period_id);
CREATE INDEX IF NOT EXISTS idx_txn_account_period ON transactions(account_id, period_id);
CREATE INDEX IF NOT EXISTS idx_je_period ON journal_entries(period_id);
CREATE INDEX IF NOT EXISTS idx_audit_object ON audit_log(object_type, object_id);
`;

db.exec(SCHEMA);

const stmtCache = new Map();
function stmt(sql) {
  let s = stmtCache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    stmtCache.set(sql, s);
  }
  return s;
}

function clean(params) {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

export const one = (sql, ...params) => stmt(sql).get(...clean(params));
export const all = (sql, ...params) => stmt(sql).all(...clean(params));
export const run = (sql, ...params) => {
  const r = stmt(sql).run(...clean(params));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};

let depth = 0;
/** Runs fn inside a transaction. Nested calls join the outer transaction. */
export function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}
