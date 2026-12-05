import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi } from '../hooks.js';
import { download, errorText } from '../api.js';
import { Button, Card, ErrorState, Loading, PageHeader, StatusPill, Money, Tabs, Empty } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { cap, dateShort } from '../format.js';

const TABS = [
  { value: '', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'approved', label: 'Approved' },
  { value: 'posted', label: 'Posted' },
  { value: 'rejected', label: 'Sent back' },
];

export default function Journals() {
  const { periodId, entityId, can, periodLocked, period, toast } = useApp();
  const navigate = useNavigate();
  const [tab, setTab] = useState('');
  const { data, error, loading, reload } = useApi(periodId ? `/journals?period_id=${periodId}${entityId ? `&entity_id=${entityId}` : ''}` : null);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const rows = tab ? data.filter((j) => j.status === tab) : data;

  return (
    <div className={`stack ${loading ? 'is-loading' : ''}`}>
      <PageHeader
        title="Journal entries"
        subtitle="Maker-checker workflow: Preparer → Reviewer → Approver → Post. Nobody approves their own entry."
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => download(`/journals/export.csv?period_id=${periodId}`, 'posted-journals.csv').catch((e) => toast(errorText(e), 'error'))}>
              Export posted (ERP file)
            </Button>
            {can('prepare') && !periodLocked && <Button icon="plus" onClick={() => navigate('/journals/new')}>New journal</Button>}
          </>
        }
      />
      <Card flush>
        <Tabs tabs={TABS.map((t) => ({ ...t, count: t.value ? data.filter((j) => j.status === t.value).length : data.length }))} value={tab} onChange={setTab} />
        {rows.length === 0 ? (
          <Empty icon="journal" title={`No journals${tab ? ' with this status' : ''} in ${period?.label}`} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Number</th><th>Date</th><th>Entity</th><th>Type</th><th>Description</th><th className="r">Amount</th><th>Preparer</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((j) => (
                  <tr key={j.id} className="clickable" onClick={() => navigate(`/journals/${j.id}`)}>
                    <td className="mono">{j.number}</td>
                    <td>{dateShort(j.je_date)}</td>
                    <td>{j.entity_code}</td>
                    <td>
                      {cap(j.type)}
                      {j.auto_reverse ? <Icon name="repeat" size={13} className="ml-xs muted" title="Auto-reverses next period" /> : null}
                    </td>
                    <td>{j.description}{j.reversal_of_number && <span className="muted small"> · reverses {j.reversal_of_number}</span>}</td>
                    <td className="r"><Money value={j.total} currency={j.currency} /></td>
                    <td>{j.preparer_name}</td>
                    <td><StatusPill status={j.status} /></td>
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
