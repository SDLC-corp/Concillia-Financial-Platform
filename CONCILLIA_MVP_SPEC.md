# Concillia — MVP Product Spec

Source: https://sdlccorp.com/products/concillia/ (read 2026-12-05). The page has no Concillia sub-pages. All figures on the page are labelled "sample data for illustration".
Note: the page spells the name both "Concillia" and "Concilia". This spec uses **Concillia**.

---

## 1. Product summary

| | |
|---|---|
| **Tagline** | "Close on schedule. Prove every balance." |
| **What it is** | Financial close and reconciliation platform: close calendars, account reconciliation, transaction matching, journals, intercompany, consolidation and audit evidence, connected to the ERP and banks. |
| **Replaces** | Close run on spreadsheets and email. |
| **Users** | Finance and accounting teams, controllers, CFOs, internal and external auditors |
| **Industries** | Healthcare, government/public sector, higher education, banking/FS, multinational enterprises, nonprofits |
| **Platform** | Responsive web app (desktop, tablet, mobile-friendly). No native mobile app. |
| **Pricing** | Custom, based on entities, transaction volume, integrations and services. No tiers. |

### Pain points it addresses
- Close tracked in spreadsheets and email, with late tasks pushing the close date.
- Manual reconciliation and transaction matching across systems.
- Intercompany mismatches between entities.
- Journal approvals without real segregation of duties.
- Audit requests handled over email, with evidence scattered.

---

## 2. User roles

| Role | Does |
|---|---|
| **Admin** | Sets up entities, users, roles, close templates, approval rules, matching rules and tolerances. No code needed. |
| **CFO** | Views dashboards. Gives final sign-off and locks the period. |
| **Controller** | Owns the close calendar, reviews reconciliations and journals, sees bottlenecks. |
| **Preparer / account owner** | Completes tasks, prepares reconciliations, explains variances, attaches support, drafts journals. |
| **Reviewer** | Reviews reconciliations and journals. |
| **Approver** | Approves reconciliations and journals. Cannot approve their own work (segregation of duties). |
| **Entity owner** | Resolves intercompany mismatches for their entity. |
| **Auditor (internal/external)** | Read-only access limited to set entities, periods and accounts. Works request lists and evidence. |

---

## 3. Feature modules (full scope from the page)

### A. Close management ("command center for the whole close")
- Close calendars and checklists for month-end, quarter-end and year-end close.
- Tasks have an owner, a due date (as a workday offset, WD-2 to WD+7), dependencies and a sign-off.
- Recurring tasks roll forward from templates each period with owners, dates and dependencies kept.
- Reminders, overdue alerts and escalation rules. Bottlenecks and the critical path are highlighted.
- One live view across all entities and departments, e.g. "November close · 14 entities · 412/606 tasks (68%) · 1 bottleneck".
- Sign-offs gate the period lock. Reopening a locked period needs approval and is logged.

### B. Account reconciliation
- Every balance sheet account has an owner and gets certified.
- **Workflow:** Import → Compare → Prepare → Certify
  1. **Import:** GL, subledger and bank balances load on a schedule.
  2. **Compare:** source balance vs. ledger balance. Variances beyond tolerance are flagged.
  3. **Prepare:** the owner explains variances, attaches support and clears exceptions.
  4. **Certify:** the reviewer and then the approver sign off. History is kept.
- **Risk rating** sets how often an account is reconciled. **Materiality** sets which items need a second look.
- Status table columns: Account, Risk, Frequency, Unreconciled amount, Aging, Status.

### C. Transaction matching
- Exact and fuzzy matching on **amount, date, reference and counterparty**.
- Four patterns:
  - **1:1:** most daily volume
  - **1:many:** a deposit batch to its receipts
  - **many:1:** split payments settling one invoice or claim
  - **many:many:** settlements and clearing with netting
- Rules and tolerance (e.g. $0 / $1 / $10) set per account.
- Each match gets one of four states: auto-matched, matched within tolerance (needs review), exception, or timing item.
- Unmatched items go to an exception queue.

### D. Bank, cash and treasury reconciliation
- Bank rec proof: bank balance + deposits in transit − outstanding checks ± book adjustments = book balance. The difference should be 0.
- Covers multibank, multicurrency, card settlements, payment gateways, merchant settlement, clearing and suspense accounts, nostro/vostro, bank fees and interest, treasury transactions, subledger→GL, and fixed assets→GL.
- UI reference: "Bank reconciliation · Operating cash · Period 11 · Bank statement to GL 1010", with a tolerance selector, a "Run matching" button and the exception queue.

### E. Journal entries
- Types: recurring, accrual, reversing, adjusting. Auto-reversal is supported.
- Entries are validated before approval (debits must equal credits).
- **Workflow:** Preparer → Reviewer → Approver → Post to ERP
- Segregation of duties is enforced: the preparer cannot approve their own entry.
- Conditional routing: amount, account and entity decide how many approvers an entry needs.
- Accrual and prepaid schedules generate, amortize and reverse entries automatically.
- Fixed assets: register, depreciation, disposal and impairment, reconciled to GL.
- Example: "JE-11-0482 · Accrued utilities" with auto-reversal.

### F. Intercompany and consolidation
- Match intercompany balances, then net and settle. Mismatches route to both entity owners.
- **Consolidation sequence:** entity trial balances certified → intercompany matched and netted → currency translation at period rates → eliminations and minority interest (NCI) → consolidated balance sheet, income statement and cash flow.
- Supports ownership structures (e.g. a subsidiary with 20% NCI), transfer pricing adjustments and cross-border intercompany.
- Example group: Holdings Inc. (parent, USD) owning US Operations, UK Services Ltd and EU Distribution. One pair shows "Matched · $240k", another "Diff · €1,860".

### G. Controls and audit ("audit-ready is the default state")
- Controls have owners and evidence. Control testing states: designed, tested, effective, remediating (sample counts: 48 / 40 / 37 / 3).
- Activity log that cannot be edited: per-account trail with timestamps and entry hashes.
- SOX workflow support. GAAP and IFRS control support.
- Auditor workspace: request lists, evidence collection, findings and remediation tracking, scoped by entity, period and account.

### H. Reporting and analytics
- Separate dashboards for the CFO, the controller and the team.
- Financial statements, reporting packages and variance analysis.
- Days-to-close trend (sample: 11 → 10 → 9 → 8 → 7 → 6) and median hours per task type (intercompany 7.0, bank recs 2.9, balance sheet recs 4.4, journals 1.8, approvals 2.4).
- Drill down by entity, owner or account. Export to Excel, CSV or PDF.

### I. AI assistance ("Suggestions you can check. Decisions you keep.")
- Suggests matches with a **confidence score and reasons** (e.g. "Confidence 0.94 · pattern accepted 11 of 12 prior periods"), with Accept / Reject.
- Flags anomalies against each account's history.
- Forecasts close risk and ranks exceptions.
- **Governance:** nothing posts without a person approving it. AI is optional, configurable per entity, explains its factors, logs every action and can be switched off.

### J. Integration and migration
- ERPs: Workday Financial Management, SAP S/4HANA, Oracle Fusion Cloud ERP, Oracle NetSuite, Microsoft Dynamics 365 Finance, Infor, PeopleSoft, and legacy ledgers.
- Also connects to banks, AP/AR subledgers, fixed assets, identity/SSO and BI tools.
- Methods: APIs, scheduled sync and secure file exchange, in real-time or batch mode. Every feed gets mapping, validation and monitoring.
- Source-to-target validation checks completeness, duplicates and mapping errors.
- Spreadsheet migration covers chart of accounts, entity and period mapping, historical reconciliations and support documents. A parallel run happens before cutover.

### K. Security and access
- Role-based access with permissions by entity, account and role. Segregation of duties is enforced.
- SSO (Microsoft Entra ID, SAML, OAuth), MFA, automated provisioning and deprovisioning, privileged access management.
- Encryption in transit and at rest. Every login and change is logged. Backup and disaster recovery. Configurable data retention.
- Accessibility: keyboard and screen-reader support, targeting WCAG 2.2 AA.
- Certifications shown on the page (ISO 27001:2022, SOC 2 Type 2, ISO 9001, ISO 22301, ISO 20000-1) belong to SDLC Corp, not to the product. Do not claim them for the MVP.

### Full scope reference: 440 capabilities across 26 areas
01 Close Mgmt (20) · 02 Account Recon (20) · 03 Transaction Matching (20) · 04 Bank/Cash/Treasury (16) · 05 Journals (15) · 06 Intercompany (14) · 07 Consolidation (15) · 08 Accruals/Prepaids/Fixed Assets (14) · 09 Workflow & Approvals (17) · 10 Controls & Compliance (18) · 11 Audit Mgmt (18) · 12 Financial Reporting (18) · 13 Dashboards & Analytics (18) · 14 AI (18) · 15 ERP Integration (22) · 16 Data Mgmt & Migration (18) · 17 Documents & Collaboration (16) · 18 Healthcare (15) · 19 Government (14) · 20 Higher Ed & Nonprofit (13) · 21 Banking/FS/Enterprise (14) · 22 Security & Identity (18) · 23 Platform Admin (16) · 24 Accessibility & UX (14) · 25 Implementation Services (21) · 26 Support & Managed Services (18)

---

## 4. Proposed MVP scope

The MVP should prove the core promise: **close on schedule, and prove every balance.**

### In the MVP (P0)
1. **Auth and RBAC:** email/password login. Roles: Admin, Controller, Preparer, Reviewer, Approver, Auditor (read-only). Access scoped by entity. Segregation of duties enforced on the server.
2. **Entities and chart of accounts:** multiple entities with a currency and parent/ownership %. Accounts carry a risk rating, a reconciliation frequency, an owner and a materiality threshold.
3. **Periods:** open, closing and locked states. Lock requires sign-off. Reopening requires approval and is logged.
4. **Close management:** close templates, tasks rolled forward per period, owners, workday due dates, dependencies, status, overdue flags, a dashboard showing progress % and bottlenecks, and sign-off.
5. **Account reconciliation:** import GL and source balances from CSV, compare against tolerance, prepare (comments and attachments), then reviewer and approver certify. Status table as described in section 3B.
6. **Transaction matching (bank vs. GL):** CSV import of bank statement and GL lines. Rules engine for exact matching plus amount/date tolerance, 1:1 and 1:many/many:1. Exception queue, manual match/unmatch, and the bank rec proof.
7. **Journal entries:** create entries (accrual, adjusting, reversing with auto-reversal). Balance validation. Preparer → Reviewer → Approver workflow with segregation of duties. "Post" marks the entry posted and exports it to CSV, standing in for the ERP push.
8. **Audit trail:** append-only activity log with hash chaining, shown per account and per object.
9. **Auditor read-only view:** an auditor scoped to entity, period and accounts can view reconciliations, evidence, approvals and logs.
10. **Dashboard:** close progress, reconciliation status breakdown, open exceptions and a days-to-close trend.

### Next phase (P1)
- Many:many matching with netting. Fuzzy matching on reference and counterparty.
- Intercompany matching with routing of mismatches to both entity owners.
- Basic consolidation: currency translation, eliminations, NCI, consolidated trial balance and statements.
- AI match suggestions with confidence and reasons, accept/reject and a per-entity toggle. Anomaly flags.
- Conditional approval routing by amount, account and entity.
- Reminders, escalation and email notifications.
- Excel and PDF exports. Variance analysis.
- Controls register and testing states. Auditor request lists.

### Later (P2+)
- Real ERP connectors (NetSuite and Workday first), bank feeds, SSO/SAML/Entra ID, MFA.
- Accrual and prepaid schedules, fixed asset register.
- SOX module, findings and remediation tracking, and the industry-specific packs.
- Spreadsheet migration tooling and parallel-run support.

---

## 5. Core data model (MVP)

```
Organization
Entity(id, name, currency, parent_id, ownership_pct)
User(id, name, email, password_hash)
RoleAssignment(user_id, role, entity_id?)          -- entity_id null = all entities
Account(id, entity_id, number, name, type, risk, frequency, materiality, owner_id)
Period(id, label, start, end, status[open|closing|locked])
CloseTemplate / TemplateTask(name, owner_role, wd_offset, depends_on[])
CloseTask(id, period_id, entity_id, name, owner_id, due_date, status, depends_on[], signed_off_by, signed_off_at)
Balance(account_id, period_id, source[gl|subledger|bank], amount)
Reconciliation(id, account_id, period_id, gl_balance, source_balance, variance, status[not_started|prepared|reviewed|certified], preparer_id, reviewer_id, approver_id)
ReconItem(recon_id, description, amount, type[timing|adjustment|exception], aging_days)
Attachment(id, owner_type, owner_id, filename, storage_key, uploaded_by)
Transaction(id, account_id, period_id, source[bank|gl], date, amount, reference, counterparty, match_group_id?)
MatchRule(account_id, fields[], amount_tol, date_tol_days, pattern)
MatchGroup(id, rule_id?, status[auto|tolerance_review|manual|exception], confidence?, matched_by)
JournalEntry(id, entity_id, period_id, number, type, description, auto_reverse, status[draft|submitted|reviewed|approved|posted|rejected], preparer_id, reviewer_id, approver_id)
JournalLine(je_id, account_id, debit, credit, memo)
AuditLog(id, ts, actor_id, action, object_type, object_id, before, after, prev_hash, hash)   -- append-only
AuditorScope(user_id, entity_ids[], period_ids[], account_ids[])
```

---

## 6. Key screens

1. **Close command center:** period and entity selector, progress bar, task board or timeline (WD-2 to WD+7), critical path, bottleneck and overdue badges.
2. **Reconciliation list:** table of Account, Risk, Frequency, Unreconciled amount, Aging and Status, with filters.
3. **Reconciliation detail:** GL vs. source balance, variance, reconciling items, attachments, comments, sign-off buttons and history.
4. **Bank reconciliation / matching:** bank and GL lines side by side, tolerance selector, "Run matching", colour-coded match states, exception queue and the rec proof panel.
5. **Journal entry editor:** header and lines, balance check, an approval stepper (Preparer → Reviewer → Approver → Posted).
6. **Activity trail:** timeline per object with timestamp, user, action and hash.
7. **Auditor workspace:** read-only, scoped view of reconciliations, evidence and logs.
8. **Dashboard:** KPIs, days-to-close trend, reconciliation status chart, exceptions.
9. **Admin:** entities, accounts, users and roles, templates, matching rules.

---

## 7. Business rules to enforce

- Nobody can approve or certify their own preparation, for journals or reconciliations.
- A journal entry can only be submitted when total debits equal total credits.
- A locked period rejects writes to its tasks, reconciliations, journals and transactions.
- Reopening a period needs approval and creates an audit entry.
- A reconciliation can only be certified when its variance is within tolerance or every variance is explained by reconciling items.
- A task cannot start until its dependencies are complete.
- Every state change writes an audit log entry. The log is append-only and hash-chained.
- AI suggestions, when added, never post or match anything without a person accepting them.

---

## 8. Suggested demo seed data (mirrors the page's sample data)
- Group: Holdings Inc. (USD, parent) owning US Operations (USD), UK Services Ltd (GBP) and EU Distribution (EUR, 20% NCI).
- Period: "November" (Period 11).
- Accounts: 1010 Operating Cash, 1200 Patient Receivables, an intercompany receivable/payable pair, accrued liabilities.
- Journal JE-11-0482 "Accrued utilities" with auto-reversal.
- Bank statement and GL lines for GL 1010, covering matched, tolerance, exception and timing cases.
- Six periods of history so the days-to-close trend shows 11 → 6.
