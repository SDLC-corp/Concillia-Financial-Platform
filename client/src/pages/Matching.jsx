import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Loading, PageHeader, Segmented, Tag, Empty, FileButton, Money, Modal } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { dateShort, money, statusLabel } from '../format.js';

const TOLERANCES = [0, 1, 10];
const STATES = ['auto', 'review', 'confirmed', 'exception', 'timing'];

export default function Matching() {
  const { accountId } = useParams();
  const navigate = useNavigate();
  const { periodId, entityId, can, periodLocked } = useApp();
  const accounts = useApi(periodId ? `/matching/accounts?period_id=${periodId}` : null);

  const list = (accounts.data || []).filter((a) => !entityId || a.entity_id === Number(entityId));
  useEffect(() => {
    if (!accountId && list.length) {
      const pick = list.find((a) => a.txn_count > 0) || list[0];
      navigate(`/matching/${pick.id}`, { replace: true });
    }
  }, [accountId, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (accounts.error) return <ErrorState error={accounts.error} onRetry={accounts.reload} />;
  if (!accounts.data) return <Loading />;
  if (!list.length) return <Empty icon="match" title="No bank accounts in scope">Mark an account as a bank account in Admin to reconcile it here.</Empty>;

  return (
    <div className="stack">
      <div className="account-tabs">
        {list.map((a) => (
          <button key={a.id} className={`account-tab ${String(a.id) === accountId ? 'active' : ''}`} onClick={() => navigate(`/matching/${a.id}`)}>
            <strong>{a.entity_code} · {a.number}</strong>
            <span>{a.name}</span>
            <span className="small">
              {a.txn_count ? `${a.unmatched} unmatched${a.to_review ? ` · ${a.to_review} to review` : ''}` : 'No lines imported'}
            </span>
          </button>
        ))}
      </div>
      {accountId && <Workspace key={`${accountId}-${periodId}`} accountId={accountId} periodId={periodId} canWork={(can('prepare') || can('manage_close')) && !periodLocked} onChange={accounts.reload} />}
    </div>
  );
}

function Workspace({ accountId, periodId, canWork, onChange }) {
  const { can, toast } = useApp();
  const { data: ws, error, reload, loading } = useApi(`/matching/${accountId}?period_id=${periodId}`);
  const [run, busy] = useAction();
  const [selected, setSelected] = useState(new Set());
  const [hoverGroup, setHoverGroup] = useState(null);
  const [stateFilter, setStateFilter] = useState('');
  const [showImport, setShowImport] = useState(false);

  const byId = useMemo(() => new Map([...(ws?.bank || []), ...(ws?.gl || [])].map((t) => [t.id, t])), [ws]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!ws) return <Loading />;

  const { account, period, rule, summary, proof, groups } = ws;
  const c = account.currency;
  const refresh = () => {
    reload();
    onChange();
    setSelected(new Set());
  };
  const canRule = can('configure') || can('manage_close');

  const setTolerance = (amount_tol) =>
    run(async () => { await api.put(`/matching/${account.id}/rule`, { amount_tol, date_tol_days: rule.date_tol_days }); reload(); }, `Tolerance set to ${money(amount_tol, c)}`);
  const runMatching = () =>
    run(async () => { const r = await api.post(`/matching/${account.id}/run`, { period_id: period.id }); refresh(); return r; },
      (r) => `Matching complete: ${r.auto} auto-matched, ${r.review} need review, ${r.remaining} lines unmatched`);
  const pushItems = () =>
    run(async () => { const r = await api.post(`/matching/${account.id}/push-items`, { period_id: period.id }); return r; },
      (r) => `${r.items} reconciling items written to the reconciliation`);

  const toggle = (t) => {
    if (!canWork || t.match_group_id) return;
    const s = new Set(selected);
    s.has(t.id) ? s.delete(t.id) : s.add(t.id);
    setSelected(s);
  };
  const sel = [...selected].map((id) => byId.get(id)).filter(Boolean);
  const selBank = sel.filter((t) => t.source === 'bank');
  const selGl = sel.filter((t) => t.source === 'gl');
  const selDiff = Math.round((selBank.reduce((s, t) => s + t.amount, 0) - selGl.reduce((s, t) => s + t.amount, 0)) * 100) / 100;

  const manualMatch = () =>
    run(async () => { await api.post(`/matching/${account.id}/manual`, { period_id: period.id, txn_ids: [...selected] }); refresh(); }, 'Lines matched');

  const reviewGroups = groups.filter((g) => g.status === 'review');
  const filterRows = (rows) => (stateFilter ? rows.filter((t) => t.state === stateFilter) : rows);

  const renderRow = (t) => (
    <tr
      key={t.id}
      className={`txn state-${t.state} ${selected.has(t.id) ? 'selected' : ''} ${hoverGroup && t.match_group_id === hoverGroup ? 'linked' : ''} ${canWork && !t.match_group_id ? 'clickable' : ''}`}
      onClick={() => toggle(t)}
      onMouseEnter={() => t.match_group_id && setHoverGroup(t.match_group_id)}
      onMouseLeave={() => setHoverGroup(null)}
    >
      <td className="state-cell"><span className={`dot dot-${t.state}`} title={statusLabel(t.state)} /></td>
      <td className="nowrap">{dateShort(t.txn_date)}</td>
      <td>
        <div className="txn-desc">{t.description}</div>
        <div className="muted small mono">{t.reference || '—'}{t.counterparty ? ` · ${t.counterparty}` : ''}</div>
      </td>
      <td className="r"><Money value={t.amount} currency={c} /></td>
    </tr>
  );

  return (
    <div className={`stack ${loading ? 'is-loading' : ''}`}>
      <PageHeader
        title={`Bank reconciliation · ${account.name}`}
        subtitle={`${account.entity_code} · ${period.label} · Bank statement to GL ${account.number} · ${summary.total} lines`}
        actions={
          <>
            {canWork && <Button variant="secondary" icon="upload" onClick={() => setShowImport(true)}>Import lines</Button>}
            {canWork && can('prepare') && ws.recon && <Button variant="secondary" icon="recon" busy={busy} onClick={pushItems}>Push to reconciliation</Button>}
            {canWork && <Button icon="play" busy={busy} onClick={runMatching}>Run matching</Button>}
          </>
        }
      />

      <Card>
        <div className="match-controls">
          <div>
            <div className="field-label">Amount tolerance</div>
            <Segmented
              value={rule.amount_tol}
              disabled={!canRule || busy}
              onChange={setTolerance}
              options={[...new Set([...TOLERANCES, rule.amount_tol])].sort((a, b) => a - b).map((v) => ({ value: v, label: money(v, c).replace('.00', '') }))}
            />
          </div>
          <div>
            <div className="field-label">Date window</div>
            <div className="pad-y">±{rule.date_tol_days} days</div>
          </div>
          <div className="legend-states">
            {STATES.map((s) => (
              <button key={s} className={`legend-state ${stateFilter === s ? 'active' : ''}`} onClick={() => setStateFilter(stateFilter === s ? '' : s)}>
                <span className={`dot dot-${s}`} /> {statusLabel(s)} <strong>{summary[s]}</strong>
              </button>
            ))}
          </div>
        </div>
        <p className="muted small mt-sm">
          Rules match on amount, date, reference and counterparty: exact 1:1 first, then 1:1 within tolerance, then one-to-many (deposit batches) and many-to-one (split payments).
          Suggestions below tolerance or without a reference need a person to accept them.
        </p>
      </Card>

      {summary.total === 0 ? (
        <Empty icon="upload" title="No statement or GL lines for this period">Import a bank statement CSV and a GL detail CSV to start matching.</Empty>
      ) : (
        <div className="grid-match">
          <Card flush title="Bank statement" subtitle={`${ws.bank.length} lines`}>
            <div className="table-wrap tall">
              <table className="table compact txns"><tbody>{filterRows(ws.bank).map(renderRow)}</tbody></table>
            </div>
          </Card>
          <Card flush title={`General ledger · ${account.number}`} subtitle={`${ws.gl.length} lines`}>
            <div className="table-wrap tall">
              <table className="table compact txns"><tbody>{filterRows(ws.gl).map(renderRow)}</tbody></table>
            </div>
          </Card>
        </div>
      )}

      {sel.length > 0 && (
        <div className="selection-bar">
          <span>{selBank.length} bank · {selGl.length} GL selected</span>
          <span>Difference <strong className={Math.abs(selDiff) <= rule.amount_tol ? 'text-ok' : 'text-bad'}>{money(selDiff, c)}</strong></span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
          <Button size="sm" busy={busy} disabled={!selBank.length || !selGl.length || Math.abs(selDiff) > rule.amount_tol} onClick={manualMatch}>Match selected</Button>
        </div>
      )}

      <div className="grid-2">
        <Card title="Suggested matches" subtitle={reviewGroups.length ? `${reviewGroups.length} need a decision` : 'Nothing to review'}>
          {reviewGroups.length === 0 ? (
            <p className="muted small">No suggestions waiting. Run matching after importing new lines.</p>
          ) : (
            <div className="suggestions">
              {reviewGroups.map((g) => (
                <div key={g.id} className="suggestion" onMouseEnter={() => setHoverGroup(g.id)} onMouseLeave={() => setHoverGroup(null)}>
                  <div className="row between">
                    <strong><Icon name="sparkle" size={14} /> Suggested match · {g.pattern}</strong>
                    <span className="confidence">Confidence {g.confidence?.toFixed(2)}</span>
                  </div>
                  <div className="sugg-lines">
                    {[...g.bankIds, ...g.glIds].map((id) => byId.get(id)).filter(Boolean).map((t) => (
                      <div key={t.id} className="small">
                        <Tag tone={t.source === 'bank' ? 'info' : 'neutral'}>{t.source === 'bank' ? 'Bank' : 'GL'}</Tag> {dateShort(t.txn_date)} · {t.description} · <Money value={t.amount} currency={c} />
                      </div>
                    ))}
                  </div>
                  <ul className="reasons">{g.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  {canWork && (
                    <div className="row gap-sm">
                      <Button size="sm" icon="check" busy={busy} onClick={() => run(async () => { await api.post(`/matching/groups/${g.id}/confirm`); refresh(); }, 'Match accepted')}>Accept match</Button>
                      <Button size="sm" variant="secondary" busy={busy} onClick={() => run(async () => { await api.post(`/matching/groups/${g.id}/unmatch`); refresh(); }, 'Suggestion rejected')}>Reject</Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {groups.filter((g) => g.status !== 'review').length > 0 && canWork && (
            <details className="mt">
              <summary className="small">Matched groups ({groups.filter((g) => g.status !== 'review').length}), expand to unmatch</summary>
              <ul className="list compact">
                {groups.filter((g) => g.status !== 'review').map((g) => {
                  const first = byId.get(g.bankIds[0]);
                  return (
                    <li key={g.id} className="list-row" onMouseEnter={() => setHoverGroup(g.id)} onMouseLeave={() => setHoverGroup(null)}>
                      <span className={`dot dot-${g.status}`} />
                      <div className="grow small">{g.pattern} · {first?.description} · {money(first?.amount, c)} {g.difference ? `· diff ${money(g.difference, c)}` : ''}</div>
                      <Button size="sm" variant="ghost" onClick={() => run(async () => { await api.post(`/matching/groups/${g.id}/unmatch`); refresh(); }, 'Unmatched')}>Unmatch</Button>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </Card>

        <Card title="Bank reconciliation proof" subtitle={`Period ${period.label} · ${account.currency}`}>
          <table className="proof">
            <tbody>
              <tr><td>Bank statement balance</td><td className="r"><Money value={proof.bankBalance} currency={c} /></td></tr>
              <tr><td>+ Deposits in transit</td><td className="r"><Money value={proof.depositsInTransit} currency={c} /></td></tr>
              <tr><td>− Outstanding payments</td><td className="r"><Money value={-proof.outstandingPayments} currency={c} /></td></tr>
              <tr className="sub"><td>Adjusted bank balance</td><td className="r"><Money value={proof.adjustedBank} currency={c} /></td></tr>
              <tr className="gap"><td>Book (GL) balance</td><td className="r"><Money value={proof.bookBalance} currency={c} /></td></tr>
              <tr><td>± Bank items not yet booked (fees, interest)</td><td className="r"><Money value={proof.bankOnly} currency={c} /></td></tr>
              <tr><td>± Tolerance differences on matches</td><td className="r"><Money value={proof.toleranceDiffs} currency={c} /></td></tr>
              <tr className="sub"><td>Adjusted book balance</td><td className="r"><Money value={proof.adjustedBook} currency={c} /></td></tr>
              <tr className={`total ${Math.abs(proof.difference) < 0.005 ? 'ok' : 'bad'}`}><td>Difference</td><td className="r"><Money value={proof.difference} currency={c} /></td></tr>
            </tbody>
          </table>
          {ws.recon ? (
            <p className="small muted mt-sm">
              Push to reconciliation writes unmatched lines and tolerance differences as reconciling items. <Link to={`/recons/${ws.recon.id}`}>Open reconciliation →</Link>
            </p>
          ) : (
            <p className="small muted mt-sm">No reconciliation is due for this account in {period.label}.</p>
          )}
        </Card>
      </div>

      {showImport && <ImportLines account={account} period={period} onClose={() => setShowImport(false)} onDone={refresh} toast={toast} />}
    </div>
  );
}

function ImportLines({ account, period, onClose, onDone }) {
  const [run, busy] = useAction();
  const [source, setSource] = useState('bank');
  const upload = async (file) => {
    const csv = await file.text();
    const ok = await run(() => api.post(`/matching/${account.id}/import`, { period_id: period.id, source, csv }), (r) => `${r.imported} lines imported`);
    if (ok) {
      onDone();
      onClose();
    }
  };
  return (
    <Modal open title={`Import lines · ${account.entity_code} ${account.number}`} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Cancel</Button>}>
      <Segmented value={source} onChange={setSource} options={[{ value: 'bank', label: 'Bank statement' }, { value: 'gl', label: 'GL detail' }]} />
      <p className="small mt">
        CSV columns: <code>date</code> (YYYY-MM-DD, within {period.label}), <code>amount</code> (deposits positive, payments negative), and optional <code>reference</code>, <code>counterparty</code>, <code>description</code>.
      </p>
      <pre className="code-sample">{'date,amount,reference,counterparty,description\n' + `${period.end_date},-120.00,FEE-2,Bank,WIRE FEES`}</pre>
      <FileButton accept=".csv,text/csv" variant="primary" busy={busy} onFile={upload}>Choose CSV file</FileButton>
    </Modal>
  );
}
