<div align="center">

# Concillia: Financial Close & Reconciliation Platform

**Close on schedule. Prove every balance.**

Close calendars, account reconciliation, bank transaction matching, maker-checker journals and audit evidence, all in one system instead of spreadsheets and email.

![Node](https://img.shields.io/badge/node-%3E%3D22.5-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-19-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/express-5-000000?logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/sqlite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Vite](https://img.shields.io/badge/vite-7-646CFF?logo=vite&logoColor=white)
![Tests](https://img.shields.io/badge/tests-19%20passing-brightgreen)
![Status](https://img.shields.io/badge/status-MVP-orange)

[Quick start](#-quick-start) · [Features](#-features) · [Demo walk-through](#-demo-walk-through) · [Architecture](#-architecture) · [API](#-api-reference) · [Roadmap](#-roadmap)

</div>

---

## Contents

- [Why Concillia](#-why-concillia)
- [Features](#-features)
- [Quick start](#-quick-start)
- [Demo accounts](#-demo-accounts)
- [Demo walk-through](#-demo-walk-through)
- [Roles & permissions](#-roles--permissions)
- [Business rules](#-business-rules)
- [Architecture](#-architecture)
- [Project structure](#-project-structure)
- [Data model](#-data-model)
- [API reference](#-api-reference)
- [CSV import formats](#-csv-import-formats)
- [Configuration](#-configuration)
- [Testing](#-testing)
- [Production build & deployment](#-production-build--deployment)
- [Security notes](#-security-notes)
- [Troubleshooting](#-troubleshooting)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)

---

## 💡 Why Concillia

Month-end close usually runs on spreadsheets, email threads and memory. That leads to:

- tasks that slip and push the close date, with no live view of what is blocking what;
- balance sheet reconciliations that are hard to evidence and easy to rubber-stamp;
- hours of manual matching between bank statements and the general ledger;
- journals approved by the same person who prepared them;
- auditors asking for evidence by email, weeks after the fact.

Concillia puts the close in one system with a few non-negotiable rules. Work follows a workflow. Nobody approves their own work. Every action is recorded in a tamper-evident log. Auditors get scoped, read-only access instead of email attachments.

This repository is the **MVP**. It implements the P0 scope from [CONCILLIA_MVP_SPEC.md](CONCILLIA_MVP_SPEC.md).

---

## ✨ Features

### 📅 Close management
- Close calendar laid out by **workday**: `WD-2` (two business days before period end) through `WD7`. Weekends are skipped automatically.
- Tasks have owners, due dates, **dependencies** and **sign-offs**. Blocked tasks cannot start or complete.
- **Critical path** highlighted in green, **bottlenecks** (overdue tasks blocking others) in red.
- Timeline and list views, with filters for open, overdue, needs sign-off and my tasks.
- **Recurring templates**: opening a new period rolls tasks forward with owners, dates and dependencies intact. Tasks can be per entity or group-level.
- **Period lock** gated by sign-offs. **Reopen** requires a reason and approval from a different person.

### 🏦 Account reconciliation
- Four-step workflow: **Import → Compare → Prepare → Certify**.
- Every account has a **risk rating**, a **frequency** (monthly, quarterly or annual), a **materiality** threshold and a **tolerance**.
- Live compare: GL − source = variance; variance − reconciling items = **unexplained difference**.
- Reconciling items (timing, adjustment, exception), preparer explanation, supporting documents and comments.
- Preparer → reviewer → approver sign-offs, with **send back** and a reason.
- Bulk balance import from CSV.

### 🔁 Bank transaction matching
- Rule-based engine matching on **amount, date, reference and counterparty**.
- Four passes: exact **1:1**, **1:1 within tolerance**, **one-to-many** (deposit batches) and **many-to-one** (split payments).
- Configurable amount tolerance ($0 / $1 / $10) and date window per account.
- **Suggested matches** show a confidence score and plain-language reasons. Someone must accept or reject them.
- Manual matching with a live difference check, plus unmatch.
- Line states: Auto-matched · Needs review · Matched · Exception · Timing item.
- **Bank reconciliation proof**: bank balance ± deposits in transit and outstanding payments versus book balance ± bank-only items and tolerance differences.
- **Push to reconciliation** writes unmatched items into the reconciliation as reconciling items.

### 📒 Journal entries
- Standard, accrual, recurring, adjusting and reversing entries.
- Validated before submission: debits must equal credits, with at least two lines and accounts from the same entity.
- **Maker-checker** workflow: Preparer → Reviewer → Approver → Post.
- **Conditional routing**: entries of 10,000 or more, and all adjusting entries, need a reviewer; smaller ones need an approver only.
- **Auto-reversal** on day 1 of the next period.
- Posting updates the GL balance on that period's reconciliations. A certified reconciliation that receives a posting goes back to *in progress* for re-certification.
- Posted journals export as CSV (the ERP hand-off in this MVP).

### 🛡️ Controls & audit
- **Append-only audit log**: database triggers reject `UPDATE` and `DELETE`.
- **SHA-256 hash chain** over every entry. **Verify integrity** recomputes it and reports the first broken link.
- Every state change, sign-in, failed sign-in, upload (with file hash) and configuration change is logged.
- Per-object activity trails on reconciliations and journals.
- **Auditor role**: read-only, scoped to chosen entities and periods.

### 📊 Dashboard
- Close progress, overdue tasks, bottlenecks and per-entity progress.
- Reconciliation status breakdown, high-risk items still open, unexplained totals.
- Bank lines left to clear, journals awaiting approval.
- **Days-to-close trend** across locked periods.
- **My work** queue: tasks, reconciliations to prepare, review or certify, and journals to review, approve or fix.
- Lock readiness with the exact blockers listed.

### ⚙️ Administration (no code required)
- Users, roles, entity access and auditor period scope.
- Legal entities with parent, ownership % (with NCI) and currency.
- Chart of accounts with risk, frequency, materiality, tolerance, owner and bank flag.
- Close template editor with dependencies.

---

## 🚀 Quick start

**Prerequisites:** [Node.js](https://nodejs.org/) **22.5 or later**, because the app uses the built-in `node:sqlite` module. It was developed on Node 24. There is no database server to install.

```bash
git clone https://github.com/SDLC-corp/Concillia-Financial-Platform.git
cd Concillia-Financial-Platform
npm install
npm run dev
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| API | http://localhost:4000/api |

On first start the API creates `server/data/concillia.db` and **loads demo data automatically**. Open the web app and click any demo account on the sign-in screen.

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts the API (with `--watch`) and the Vite dev server together |
| `npm run seed` | Resets the database and reloads demo data. **Stop the server first** |
| `npm test` | Runs engine unit tests and end-to-end API tests |
| `npm run build` | Builds the client into `client/dist` |
| `npm start` | Runs the API and serves the built client on port 4000 |

---

## 👥 Demo accounts

All demo accounts use the password **`demo1234`**.

| Email | Role | Access |
|---|---|---|
| `admin@concillia.demo` | Administrator | All entities; configuration |
| `cfo@concillia.demo` | CFO | Final sign-off, period lock, reopen approval |
| `controller@concillia.demo` | Controller | Runs the close; prepares, reviews, approves |
| `preparer@concillia.demo` | Preparer | HOLD and USOP only |
| `preparer2@concillia.demo` | Preparer | UKSV and EUDS only |
| `reviewer@concillia.demo` | Reviewer | Reviews reconciliations and journals |
| `approver@concillia.demo` | Approver | Approves, certifies, posts |
| `auditor@concillia.demo` | Auditor | Read-only; HOLD and USOP; current and prior period |

### What the demo data contains

- **Group:** Holdings Inc. (USD, parent), US Operations (USD), UK Services Ltd (GBP) and EU Distribution (EUR, 80% owned, so 20% NCI).
- **Open period:** always **last month** relative to today, so the demo never goes stale. Six earlier periods are locked, with a days-to-close trend of 11 → 6.
- **Close:** 39 tasks generated from a 12-step template. The close is partly complete, and two late tasks create bottlenecks.
- **Reconciliations:** 18 accounts at every stage: not started, in progress, sent back, prepared, reviewed and certified.
- **Bank matching:** about 50 bank and GL lines on USOP operating cash. They include exact matches, tolerance differences, a deposit batch, a split payment, bank fees and interest, deposits in transit, an outstanding check and a stale exception.
- **Journals:** entries at every approval stage, plus an auto-reversal carried from the prior period.

> All names, figures and companies in the demo data are fictional.

---

## 🧭 Demo walk-through

A 10-minute tour that shows the core value:

1. **Sign in as the Controller → Dashboard.** See close progress, the two bottlenecks, reconciliation status and lock readiness.
2. **Close.** Browse the timeline (`WD-2 … WD7`). Click a red bottleneck to see what it blocks, who owns it and its comments.
3. **Bank matching → USOP · 1010.** Set the tolerance to **$10** and click **Run matching**. This produces 19 auto-matches and 4 suggestions with confidence scores, covering 1:1, a deposit batch (1:many) and a split payment (many:1). Accept the suggestions, then click **Push to reconciliation**. The proof shows **Difference $0.00**.
4. **Reconciliations → 1010 Operating Cash.** The unexplained difference is now zero. Sign in as **Sam** (preparer) to submit, **Marcus** (reviewer) to review, and **Nina** (approver) to certify. Try certifying as the preparer: the button is disabled.
5. **Journals → `JE-xx-0482` Accrued utilities.** It needs review because it is ≥ 10,000. Review as Marcus, approve as Nina, then **Post to ledger**.
6. **Audit trail → Verify integrity.** Every action you just took appears in the log, and the hash chain verifies.
7. **Sign in as the Auditor.** Everything is read-only, and only HOLD and USOP are visible.

---

## 🔐 Roles & permissions

Capabilities are granted by role. **Segregation of duties is enforced separately, by identity**: even a role with every capability cannot review or approve its own work.

| Capability | Admin | CFO | Controller | Preparer | Reviewer | Approver | Auditor |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| View data (within scope) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Prepare (recs, journals, matching) | ✅ | | ✅ | ✅ | ✅ | ✅ | |
| Review | ✅ | ✅ | ✅ | | ✅ | ✅ | |
| Approve / certify / post | ✅ | ✅ | ✅ | | | ✅ | |
| Manage close (tasks, periods, rules) | ✅ | ✅ | ✅ | | | | |
| Lock period / approve reopen | ✅ | ✅ | | | | | |
| Configure (users, accounts, template) | ✅ | | | | | | |

**Scoping:** any user can be limited to specific entities. Auditors can also be limited to specific periods. Out-of-scope records return `403`, and the auditor role is blocked from every write endpoint.

---

## 📏 Business rules

All rules are enforced **on the server**. The UI only mirrors them.

| Area | Rule |
|---|---|
| Segregation of duties | Reviewers ≠ preparer. Approvers ≠ preparer and ≠ reviewer. Task sign-off ≠ the person who completed it. Reopen approver ≠ requester. |
| Journals | Submit requires debits = credits, ≥ 2 lines and one side per line. Entries ≥ 10,000 or adjusting need reviewer + approver; otherwise approver only. Only approved entries can be posted. |
| Reconciliations | Prepare requires the unexplained difference to be within the account tolerance. Variance ≥ materiality also requires an explanation. Certified recs are read-only until a posting resets them. |
| Close tasks | Cannot start or complete while dependencies are open. A completed task cannot be reopened once downstream work has started. |
| Period lock | Requires every task done and signed off, every reconciliation certified, and no journal pending. A locked period rejects all writes. |
| Matching | Manual matches must net within tolerance. Suggestions below 0.90 confidence, or with any amount difference, require acceptance. |
| Audit | Every mutation writes a hash-chained entry. The log table rejects `UPDATE` and `DELETE`. |

---

## 🏗 Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React 19 SPA<br/>React Router · Vite]
  end
  subgraph API[Express 5 API]
    AUTH[Auth & sessions<br/>roles · scope · SoD]
    ROUTES[REST routes]
    SVC[Domain services<br/>close · matching · journals]
    AUDIT[Audit log<br/>SHA-256 hash chain]
  end
  DB[(SQLite<br/>node:sqlite)]
  FILES[(Uploads<br/>server/data/uploads)]

  UI -- "/api (JSON, Bearer token)" --> AUTH --> ROUTES --> SVC --> DB
  ROUTES --> AUDIT --> DB
  ROUTES --> FILES
```

**Design choices**

- **No native dependencies on the server.** `node:sqlite` is built into Node, so `npm install` never compiles anything and there is no database server to run.
- **Synchronous SQLite with explicit transactions.** Multi-step operations (posting, matching, period creation) are atomic.
- **Pure domain modules.** The matching engine and date logic have no I/O and are unit-tested directly.
- **Hand-written UI.** There is no component library. Charts are SVG and CSS. The production bundle is about 112 KB gzipped.

### Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite 7, plain CSS |
| Backend | Node.js ≥ 22.5, Express 5 (ESM) |
| Database | SQLite via `node:sqlite` (WAL mode, foreign keys on) |
| Auth | scrypt password hashing, random 256-bit session tokens |
| Tests | `node:test` (unit tests plus end-to-end API tests against a throwaway database) |

---

## 📁 Project structure

```
.
├── client/                      React SPA
│   ├── index.html
│   ├── vite.config.js           dev proxy /api → :4000
│   └── src/
│       ├── main.jsx             routes
│       ├── app-context.jsx      session, selected period/entity, toasts
│       ├── api.js               fetch wrapper, downloads, file encoding
│       ├── hooks.js             useApi, useAction
│       ├── format.js            money/date formatting, status labels
│       ├── styles.css
│       ├── components/          Layout, UI kit, charts, comments/attachments, icons
│       └── pages/               Dashboard, Close, Reconciliations, ReconDetail, Matching,
│                                Journals, JournalForm, JournalDetail, AuditTrail, Admin, Login
├── server/
│   ├── src/
│   │   ├── index.js             app bootstrap; auto-seeds empty DB; serves client/dist
│   │   ├── db.js                schema, query helpers, transactions
│   │   ├── auth.js              passwords, sessions, capabilities, scoping, SoD
│   │   ├── audit.js             hash-chained audit log + verification
│   │   ├── closeService.js      task generation, recon generation, critical path
│   │   ├── matchEngine.js       matching passes, classification, bank proof
│   │   ├── journalService.js    validation, routing, posting effects, reversals
│   │   ├── util.js              errors, dates/workdays, CSV
│   │   ├── seedData.js          demo data
│   │   ├── seed.js              reset + reseed CLI
│   │   └── routes/              auth, meta, periods, close, recons, matching,
│   │                            journals, audit, dashboard, collab, admin
│   ├── test/                    engine.test.js, api.test.js
│   └── data/                    SQLite DB + uploads (git-ignored)
├── CONCILLIA_MVP_SPEC.md        product spec and MVP scope
└── package.json                 npm workspaces + root scripts
```

---

## 🗄 Data model

```mermaid
erDiagram
  ENTITY ||--o{ ACCOUNT : has
  ENTITY ||--o{ CLOSE_TASK : has
  PERIOD ||--o{ CLOSE_TASK : contains
  PERIOD ||--o{ RECONCILIATION : contains
  ACCOUNT ||--o{ RECONCILIATION : "reconciled by"
  RECONCILIATION ||--o{ RECON_ITEM : explains
  ACCOUNT ||--o{ TRANSACTION : "bank & GL lines"
  MATCH_GROUP ||--o{ TRANSACTION : groups
  ENTITY ||--o{ JOURNAL_ENTRY : books
  JOURNAL_ENTRY ||--o{ JOURNAL_LINE : has
  CLOSE_TEMPLATE ||--o{ TEMPLATE_TASK : defines
  USER ||--o{ AUDIT_LOG : acts
```

Main tables: `users`, `user_entities`, `user_periods`, `sessions`, `entities`, `periods`, `reopen_requests`, `accounts`, `close_templates`, `template_tasks`, `close_tasks`, `reconciliations`, `recon_items`, `transactions`, `match_rules`, `match_groups`, `journal_entries`, `journal_lines`, `comments`, `attachments` and `audit_log`. The full schema is in [server/src/db.js](server/src/db.js).

**Sign convention:** balances are stored debit-positive (assets positive, liabilities negative). Bank and GL lines are signed from the cash account's point of view (deposits +, payments −). A reconciling item's amount explains *GL − source*.

---

## 🔌 API reference

All endpoints are under `/api`. They use JSON and require `Authorization: Bearer <token>`, except the login, demo-users and health endpoints. Errors return `{ "error": "message", "details": {...} }` with an appropriate status: `400` validation, `401` auth, `403` permission or segregation of duties, `404`, `409` state conflict.

<details>
<summary><b>Auth & reference data</b></summary>

| Method | Path | Description |
|---|---|---|
| POST | `/auth/login` | `{email, password}` → `{token, user}` |
| POST | `/auth/logout` | End the session |
| GET | `/auth/me` | Current user, capabilities and scope |
| GET | `/auth/demo-users` | Demo accounts for the sign-in page (disable with `DEMO_LOGINS=off`) |
| GET | `/health` | Liveness check |
| GET | `/meta` | Entities, periods, accounts and users (scoped) |
| GET | `/dashboard?period_id&entity_id` | Dashboard aggregates and the "my work" queue |

</details>

<details>
<summary><b>Periods & close</b></summary>

| Method | Path | Description |
|---|---|---|
| GET | `/periods` · `/periods/:id` | Periods; detail includes lock blockers and reopen requests |
| POST | `/periods` | Open the next period (generates tasks, recons, auto-reversals) |
| POST | `/periods/:id/lock` | Certify and lock (`409` with `details.blockers` if not ready) |
| POST | `/periods/:id/reopen-requests` | `{reason}` request a reopen |
| POST | `/periods/reopen-requests/:rid/decide` | `{approve}` approve or deny |
| GET | `/close/tasks?period_id&entity_id` | Tasks with `blocked`, `overdue`, `bottleneck`, `critical` |
| POST | `/close/tasks` | Add an ad-hoc task |
| PATCH | `/close/tasks/:id` | `{notes, owner_id}` |
| POST | `/close/tasks/:id/status` | `{status: not_started \| in_progress \| done}` |
| POST | `/close/tasks/:id/signoff` | Sign off a completed task |
| POST | `/close/generate` | `{period_id}` generate tasks from the template |
| GET | `/close/templates` | Template with tasks |
| POST | `/close/templates/:id/tasks` | Add a template task |
| PUT / DELETE | `/close/template-tasks/:id` | Edit or remove a template task |

</details>

<details>
<summary><b>Reconciliations</b></summary>

| Method | Path | Description |
|---|---|---|
| GET | `/recons?period_id&entity_id` | List with variance, unexplained, aging and flags |
| GET | `/recons/:id` | Detail with items, history and matching summary |
| PUT | `/recons/:id/balances` | `{gl_balance, source_balance}` |
| POST | `/recons/:id/items` | `{description, amount, type, item_date}` |
| DELETE | `/recons/:id/items/:itemId` | Remove an item |
| POST | `/recons/:id/prepare` | `{explanation}` submit for review |
| POST | `/recons/:id/review` · `/approve` | Review, then certify |
| POST | `/recons/:id/reject` | `{reason}` send back |
| POST | `/recons/import` | `{period_id, csv}` bulk balances |

</details>

<details>
<summary><b>Bank matching</b></summary>

| Method | Path | Description |
|---|---|---|
| GET | `/matching/accounts?period_id` | Bank accounts with line and unmatched counts |
| GET | `/matching/:accountId?period_id` | Workspace: lines, groups, summary, proof |
| PUT | `/matching/:accountId/rule` | `{amount_tol, date_tol_days}` |
| POST | `/matching/:accountId/run` | `{period_id}` run the matching engine |
| POST | `/matching/:accountId/manual` | `{period_id, txn_ids[]}` |
| POST | `/matching/groups/:gid/confirm` | Accept a suggestion |
| POST | `/matching/groups/:gid/unmatch` | Reject a suggestion or unmatch |
| POST | `/matching/:accountId/import` | `{period_id, source: bank \| gl, csv}` |
| POST | `/matching/:accountId/push-items` | Write unmatched items to the reconciliation |

</details>

<details>
<summary><b>Journals</b></summary>

| Method | Path | Description |
|---|---|---|
| GET | `/journals?period_id&entity_id&status` | List |
| GET | `/journals/export.csv?period_id` | Posted entries (ERP file) |
| GET | `/journals/:id` | Detail with lines, history and reversal |
| POST | `/journals` | Create a draft |
| PUT / DELETE | `/journals/:id` | Edit (draft or rejected) or delete (draft) |
| POST | `/journals/:id/submit` · `/review` · `/approve` · `/post` | Workflow steps |
| POST | `/journals/:id/reject` | `{reason}` |

</details>

<details>
<summary><b>Audit, collaboration & admin</b></summary>

| Method | Path | Description |
|---|---|---|
| GET | `/audit?action&entity_id&period_id&limit` | Audit entries (scoped) |
| GET | `/audit/verify` | `{ok, count, brokenAt, head}` |
| GET / POST | `/comments?owner_type&owner_id` | Comments on a `recon`, `journal` or `task` |
| GET / POST | `/attachments?owner_type&owner_id` | Supporting files (base64 upload, ≤ 10 MB) |
| GET | `/attachments/:id/download` | Download a file |
| GET / POST | `/admin/users` · PUT `/admin/users/:id` | User management |
| POST | `/admin/entities` · PUT `/admin/entities/:id` | Entity management |
| POST | `/admin/accounts` · PUT `/admin/accounts/:id` | Account management |

</details>

---

## 📄 CSV import formats

**Reconciliation balances** (Reconciliations → *Import balances*):

```csv
entity,account,gl_balance,source_balance
USOP,2100,-238900.00,-238900.00
UKSV,2000,-201400.00,-199850.00
```

**Bank statement or GL detail** (Bank matching → *Import lines*):

```csv
date,amount,reference,counterparty,description
2026-11-30,-120.00,FEE-2,Bank,WIRE FEES
```

- Dates are `YYYY-MM-DD` and must fall inside the period. Amounts are signed (deposits +, payments −).
- Amounts may include `$ € £`, thousands separators or accounting parentheses: `(1,234.50)`.
- A UTF-8 BOM, quoted fields and CRLF line endings are all handled.

---

## 🔧 Configuration

All settings are optional environment variables.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | API port |
| `DATA_DIR` | `server/data` | Where the SQLite file and uploads are stored |
| `DB_NAME` | `concillia.db` | Database file name |
| `SESSION_HOURS` | `12` | Session lifetime |
| `DEMO_LOGINS` | *(on)* | Set to `off` to hide demo accounts on the sign-in page |

---

## 🧪 Testing

```bash
npm test
```

19 tests in two suites:

- **`engine.test.js`**: matching passes (exact, tolerance, date window, 1:many, many:1), bank proof, timing versus exception classification, workday calendar, CSV parsing.
- **`api.test.js`**: starts a real server on a random port with a throwaway, freshly seeded database, then checks:
  - authentication;
  - the full journal workflow, including segregation of duties;
  - matching, push to reconciliation and certification;
  - tolerance gating on reconciliations;
  - auditor read-only access and entity scoping;
  - period lock gating, task dependencies and audit chain integrity.

---

## 📦 Production build & deployment

```bash
npm install
npm run build      # outputs client/dist
npm start          # API + static client on http://localhost:4000
```

When `client/dist` exists, the API serves the SPA and falls back to `index.html` for client-side routes. Persist `DATA_DIR` on a durable volume.

**Before a real deployment:**

- set `DEMO_LOGINS=off` and replace the demo users;
- put the app behind HTTPS (a reverse proxy such as nginx or Caddy);
- back up `DATA_DIR`, which holds the database and uploaded evidence;
- review the [roadmap](#-roadmap) items for SSO and MFA.

---

## 🔒 Security notes

- **Passwords:** hashed with scrypt and a per-user salt, compared in constant time.
- **Sessions:** random 256-bit tokens with expiry. Deactivating a user or resetting their password ends their sessions.
- **Uploads:** stored under random names, with file names sanitised, 10 MB limit and a SHA-256 hash recorded in the audit log.
- **Server-side enforcement:** all permission, scope and segregation-of-duties checks run on the server.
- **Audit log:** append-only at the database level. The hash chain makes edits outside the app detectable.
- **Not in the MVP:** SSO, MFA, rate limiting and encryption at rest. See the roadmap.

---

## 🩺 Troubleshooting

| Problem | Fix |
|---|---|
| `npm run seed` says it cannot delete the database | Stop the running server first. Windows locks the SQLite file. |
| `Cannot find module 'node:sqlite'` | Upgrade to Node.js 22.5 or later. |
| `An Application Control policy has blocked this file … rollup` | Already handled: `client/package.json` aliases `rollup` to the WebAssembly build `@rollup/wasm-node`. Run a clean `npm install`. |
| Port 4000 or 5173 already in use | Stop the other process, or set `PORT` (and update the proxy in `client/vite.config.js`). |
| Demo looks out of date | The open period is "last month" at seed time. Run `npm run seed` to refresh. |

---

## 🗺 Roadmap

| Phase | Scope |
|---|---|
| **P0 – MVP (this repo)** ✅ | Auth and RBAC, entities and accounts, periods and lock, close management, reconciliations, bank matching, journals, audit trail, auditor view, dashboard, admin |
| **P1** | Many-to-many matching with netting · fuzzy reference matching · intercompany matching · basic consolidation (FX translation, eliminations, NCI) · AI match suggestions and anomaly flags · email reminders and escalation · Excel and PDF exports · controls register and auditor request lists |
| **P2+** | ERP connectors (NetSuite, Workday, SAP S/4HANA, Oracle, Dynamics 365) · bank feeds · SSO (Entra ID, SAML, OAuth) and MFA · accrual and prepaid schedules · fixed-asset register · SOX module · industry packs (healthcare, public sector, higher ed, financial services) · spreadsheet migration tooling |

See [CONCILLIA_MVP_SPEC.md](CONCILLIA_MVP_SPEC.md) for the full product scope.

---

## 🤝 Contributing

1. Create a branch from `main`: `git checkout -b feature/short-description`.
2. Keep business rules on the server and add a test in `server/test/` for any new rule.
3. Run `npm test` and `npm run build` before opening a pull request.
4. Describe the user-facing change and any new endpoints in the PR.

---

<div align="center">

Built by **SDLC Corp** · Concillia MVP

</div>
