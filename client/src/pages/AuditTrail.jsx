import { useState } from 'react';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Loading, PageHeader, Empty, Tag } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { dateTime } from '../format.js';

const ACTIONS = [
  ['', 'All activity'],
  ['task', 'Close tasks'],
  ['recon', 'Reconciliations'],
  ['matching', 'Matching'],
  ['journal', 'Journals'],
  ['period', 'Periods'],
  ['auth', 'Sign-ins'],
  ['user', 'Users'],
  ['account', 'Accounts'],
  ['attachment', 'Documents'],
];

export default function AuditTrail() {
  const { periodId, entityId, user } = useApp();
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [verify, setVerify] = useState(null);
  const [run, busy] = useAction();
  const params = new URLSearchParams({ limit: '500' });
  if (action) params.set('action', action);
  if (entityId) params.set('entity_id', entityId);
  if (periodId) params.set('period_id', periodId);
  const { data, error, loading, reload } = useApi(`/audit?${params}`);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const rows = q ? data.filter((r) => `${r.summary} ${r.actor_name} ${r.action}`.toLowerCase().includes(q.toLowerCase())) : data;

  return (
    <div className={`stack ${loading ? 'is-loading' : ''}`}>
      <PageHeader
        title="Audit trail"
        subtitle="Every login and change, timestamped and hash-chained. Entries cannot be edited or deleted."
        actions={
          <Button variant="secondary" icon="shield" busy={busy} onClick={() => run(async () => setVerify(await api.get('/audit/verify')))}>
            Verify integrity
          </Button>
        }
      />
      {verify && (
        <div className={`banner ${verify.ok ? 'banner-ok' : 'banner-bad'}`}>
          <Icon name={verify.ok ? 'check' : 'alert'} />
          {verify.ok
            ? <>Chain verified: all {verify.count} entries hash correctly. Head <code className="hash">#{verify.head?.slice(0, 16)}</code></>
            : <>Integrity failure at entry #{verify.brokenAt}. The log has been altered outside the application.</>}
        </div>
      )}
      {user.role === 'auditor' && <div className="banner banner-info"><Icon name="shield" /> Showing activity for your assigned entities and periods only.</div>}
      <Card flush>
        <div className="toolbar">
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            {ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <input className="search" placeholder="Search activity…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="muted small grow-right">{rows.length} entries · filtered to the selected period and entity</span>
        </div>
        {rows.length === 0 ? (
          <Empty icon="audit" title="No activity matches" />
        ) : (
          <div className="table-wrap">
            <table className="table compact">
              <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Detail</th><th>Hash</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap small">{dateTime(r.ts)}</td>
                    <td className="nowrap">{r.actor_name || <span className="muted">System</span>}</td>
                    <td><Tag tone={r.action.includes('reject') || r.action.includes('failed') ? 'bad' : r.action.includes('certif') || r.action.includes('posted') || r.action.includes('locked') ? 'ok' : 'neutral'}>{r.action}</Tag></td>
                    <td>{r.entity_code || '—'}</td>
                    <td>{r.summary}</td>
                    <td><code className="hash" title={`prev ${r.prev_hash}\nthis ${r.hash}`}>#{r.hash.slice(0, 10)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
