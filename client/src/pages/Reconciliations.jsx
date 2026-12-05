import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Loading, PageHeader, StatusPill, RiskBadge, Money, Tag, Modal, FileButton, Empty } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { cap } from '../format.js';

const STATUSES = ['not_started', 'in_progress', 'rejected', 'prepared', 'reviewed', 'certified'];

export default function Reconciliations() {
  const { periodId, entityId, can, periodLocked } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [risk, setRisk] = useState('');
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const { data, error, loading, reload } = useApi(periodId ? `/recons?period_id=${periodId}${entityId ? `&entity_id=${entityId}` : ''}` : null);

  const rows = useMemo(
    () =>
      (data || []).filter(
        (x) =>
          (!status || x.status === status) &&
          (!risk || x.risk === risk) &&
          (!q || `${x.number} ${x.account_name} ${x.entity_code} ${x.owner_name}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [data, status, risk, q],
  );

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const counts = Object.fromEntries(STATUSES.map((s) => [s, data.filter((x) => x.status === s).length]));
  const setStatus = (s) => {
    const p = new URLSearchParams(params);
    if (s && s !== status) p.set('status', s);
    else p.delete('status');
    setParams(p, { replace: true });
  };

  return (
    <div className={`stack ${loading ? 'is-loading' : ''}`}>
      <PageHeader
        title="Account reconciliations"
        subtitle="Every balance sheet account, owned and certified: Import → Compare → Prepare → Certify"
        actions={can('prepare') && !periodLocked && <Button variant="secondary" icon="upload" onClick={() => setImporting(true)}>Import balances</Button>}
      />

      <div className="status-chips">
        {STATUSES.map((s) => (
          <button key={s} className={`status-chip ${status === s ? 'active' : ''}`} onClick={() => setStatus(s)}>
            <StatusPill status={s} />
            <strong>{counts[s]}</strong>
          </button>
        ))}
      </div>

      <Card flush>
        <div className="toolbar">
          <input className="search" placeholder="Search account, entity or owner…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={risk} onChange={(e) => setRisk(e.target.value)}>
            <option value="">All risk levels</option>
            <option value="high">High risk</option>
            <option value="medium">Medium risk</option>
            <option value="low">Low risk</option>
          </select>
          {(status || risk || q) && <Button variant="ghost" size="sm" onClick={() => { setStatus(''); setRisk(''); setQ(''); }}>Clear filters</Button>}
          <span className="muted small grow-right">{rows.length} of {data.length}</span>
        </div>
        {rows.length === 0 ? (
          <Empty icon="recon" title="No reconciliations match" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Entity</th><th>Account</th><th>Risk</th><th>Frequency</th>
                  <th className="r">GL balance</th><th className="r">Source balance</th><th className="r">Unreconciled</th>
                  <th className="r">Aging</th><th>Owner</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id} className="clickable" onClick={() => navigate(`/recons/${x.id}`)}>
                    <td>{x.entity_code}</td>
                    <td>
                      <span className="mono">{x.number}</span> {x.account_name}
                      {x.is_bank ? <Tag tone="info" icon="match">Bank</Tag> : null}
                      {x.needs_second_look && x.status !== 'certified' ? <Icon name="flag" size={13} className="text-warn ml-xs" title="Variance above materiality: needs a second look" /> : null}
                    </td>
                    <td><RiskBadge risk={x.risk} /></td>
                    <td>{cap(x.frequency)}</td>
                    <td className="r"><Money value={x.gl_balance} currency={x.currency} /></td>
                    <td className="r"><Money value={x.source_balance} currency={x.currency} /></td>
                    <td className="r"><Money value={x.unexplained} currency={x.currency} tone={x.within_tolerance ? 'muted' : 'bad'} /></td>
                    <td className="r">{x.status === 'certified' ? '—' : `${x.aging_days}d`}</td>
                    <td>{x.owner_name || '—'}</td>
                    <td><StatusPill status={x.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {importing && <ImportModal periodId={periodId} onClose={() => setImporting(false)} onDone={reload} />}
    </div>
  );
}

function ImportModal({ periodId, onClose, onDone }) {
  const [run, busy] = useAction();
  const [result, setResult] = useState(null);
  const upload = async (file) => {
    const csv = await file.text();
    const r = await run(() => api.post('/recons/import', { period_id: periodId, csv }), (x) => `${x.updated} balances imported`);
    if (r) {
      setResult(r);
      onDone();
    }
  };
  const sample = 'entity,account,gl_balance,source_balance\nUSOP,2100,-238900.00,-238900.00\nUKSV,2000,-201400.00,-199850.00';
  return (
    <Modal open title="Import balances" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <p className="small">
        Upload a CSV of GL and source (subledger or bank) balances for this period. The MVP uses file import in place of a live ERP connector.
        Certified reconciliations are skipped.
      </p>
      <pre className="code-sample">{sample}</pre>
      <FileButton accept=".csv,text/csv" onFile={upload} busy={busy} variant="primary">Choose CSV file</FileButton>
      {result && (
        <div className="mt">
          <p className="small"><strong>{result.updated}</strong> updated · <strong>{result.created}</strong> created · <strong>{result.skipped.length}</strong> skipped</p>
          {result.skipped.length > 0 && <ul className="small muted">{result.skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
        </div>
      )}
    </Modal>
  );
}
