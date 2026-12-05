import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Loading, PageHeader, StatusPill, Money, PromptModal, Stepper, Tag } from '../components/ui.jsx';
import { Collab, History } from '../components/Collab.jsx';
import { Icon } from '../components/icons.jsx';
import { cap, date, dateTime } from '../format.js';

export default function JournalDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, can } = useApp();
  const { data: je, error, reload } = useApi(`/journals/${id}`);
  const [run, busy] = useAction();
  const [rejecting, setRejecting] = useState(false);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!je) return <Loading />;

  const c = je.currency;
  const isPreparer = je.preparer_id === user.id;
  const editable = ['draft', 'rejected'].includes(je.status) && isPreparer;
  const act = (path, msg, body) => run(async () => { const r = await api.post(`/journals/${je.id}/${path}`, body); reload(); return r; }, msg);

  const awaitingReview = je.status === 'submitted' && je.requires_review;
  const awaitingApproval = je.status === 'reviewed' || (je.status === 'submitted' && !je.requires_review);
  const sodReview = isPreparer;
  const sodApprove = isPreparer || je.reviewer_id === user.id;

  const order = ['draft', 'submitted', 'reviewed', 'approved', 'posted'];
  const idx = je.status === 'rejected' ? 0 : order.indexOf(je.status);
  const st = (i) => (idx > i ? 'done' : idx === i ? 'current' : 'todo');
  const debit = je.lines.reduce((s, l) => s + l.debit, 0);
  const credit = je.lines.reduce((s, l) => s + l.credit, 0);

  return (
    <div className="stack">
      <PageHeader
        back={<button className="back-link" onClick={() => navigate('/journals')}><Icon name="back" size={14} /> Journals</button>}
        title={<>{je.number} · {je.description} <StatusPill status={je.status} /></>}
        subtitle={<>{je.entity_code} · {je.period_label} · {cap(je.type)} · {date(je.je_date)}{je.auto_reverse ? ' · auto-reverses next period' : ''}</>}
        actions={
          <>
            {editable && (
              <>
                {je.status === 'draft' && <Button variant="ghost" icon="trash" busy={busy} onClick={async () => { const ok = await run(() => api.del(`/journals/${je.id}`), 'Draft deleted'); if (ok) navigate('/journals'); }}>Delete</Button>}
                <Button variant="secondary" onClick={() => navigate(`/journals/${je.id}/edit`)}>Edit</Button>
                <Button icon="check" busy={busy} onClick={() => act('submit', 'Submitted for approval')}>Submit</Button>
              </>
            )}
            {awaitingReview && can('review') && (
              <>
                <Button variant="secondary" busy={busy} disabled={sodReview} onClick={() => setRejecting(true)}>Reject</Button>
                <Button icon="check" busy={busy} disabled={sodReview} title={sodReview ? 'Segregation of duties: you prepared this entry' : ''} onClick={() => act('review', 'Reviewed')}>Mark reviewed</Button>
              </>
            )}
            {awaitingApproval && can('approve') && (
              <>
                <Button variant="secondary" busy={busy} disabled={isPreparer} onClick={() => setRejecting(true)}>Reject</Button>
                <Button icon="shield" busy={busy} disabled={sodApprove} title={sodApprove ? 'Segregation of duties: the preparer cannot approve their own entry' : ''} onClick={() => act('approve', 'Approved')}>Approve</Button>
              </>
            )}
            {je.status === 'approved' && (can('approve') || can('manage_close')) && (
              <Button icon="upload" busy={busy} onClick={() => act('post', (r) => (r?.reversalId ? 'Posted; reversing entry created in next period' : 'Posted to ledger'))}>Post to ledger</Button>
            )}
          </>
        }
      />

      <Stepper
        steps={[
          { label: 'Preparer', sub: je.preparer_name, state: je.status === 'draft' || je.status === 'rejected' ? 'current' : 'done' },
          je.requires_review
            ? { label: 'Reviewer', sub: je.reviewer_name || 'Pending', state: st(1) }
            : { label: 'Reviewer', sub: 'Not required (under threshold)', state: idx >= 1 ? 'done' : 'todo' },
          { label: 'Approver', sub: je.approver_name || 'Pending', state: idx >= 3 ? 'done' : awaitingApproval ? 'current' : 'todo' },
          { label: 'Post to ledger', sub: je.posted_by_name ? `${je.posted_by_name} · ${dateTime(je.posted_at)}` : 'After approval', state: je.status === 'posted' ? 'done' : je.status === 'approved' ? 'current' : 'todo' },
        ]}
      />

      {je.status === 'rejected' && (
        <div className="banner banner-bad"><Icon name="alert" /> Rejected by {je.rejected_by_name}: “{je.rejected_reason}”</div>
      )}
      {sodApprove && awaitingApproval && can('approve') && (
        <div className="banner banner-info"><Icon name="shield" /> You {isPreparer ? 'prepared' : 'reviewed'} this entry, so a different approver must sign off.</div>
      )}

      <div className="grid-main">
        <div className="stack">
          <Card title="Lines" flush>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Account</th><th>Memo</th><th className="r">Debit</th><th className="r">Credit</th></tr></thead>
                <tbody>
                  {je.lines.map((l) => (
                    <tr key={l.id}>
                      <td><span className="mono">{l.account_number}</span> {l.account_name}</td>
                      <td className="muted">{l.memo || '—'}</td>
                      <td className="r">{l.debit ? <Money value={l.debit} currency={c} /> : ''}</td>
                      <td className="r">{l.credit ? <Money value={l.credit} currency={c} /> : ''}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>{Math.abs(debit - credit) < 0.005 ? <span className="text-ok"><Icon name="check" size={14} /> Balanced</span> : <span className="text-bad">Out of balance</span>}</td>
                    <td className="r"><Money value={debit} currency={c} /></td>
                    <td className="r"><Money value={credit} currency={c} /></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
          {(je.reversal || je.reversal_of_number) && (
            <Card title="Reversal">
              {je.reversal && <p>Reversed by <Link to={`/journals/${je.reversal.id}`}>{je.reversal.number}</Link> <StatusPill status={je.reversal.status} /> on day 1 of the next period.</p>}
              {je.reversal_of_number && <p>Automatically reverses <Link to={`/journals/${je.reversal_of}`}>{je.reversal_of_number}</Link>.</p>}
            </Card>
          )}
          <Collab ownerType="journal" ownerId={je.id} locked={false} />
        </div>
        <div className="stack">
          <Card title="Approval routing">
            <p className="small">
              {je.requires_review ? <Tag tone="info">Reviewer + approver</Tag> : <Tag tone="neutral">Approver only</Tag>}{' '}
              {je.requires_review ? 'Amount at or over threshold, or adjusting entry.' : 'Amount under the review threshold.'}
            </p>
            <p className="muted small">The preparer can never review or approve their own entry. Posting updates the GL balance on this period's reconciliations.</p>
          </Card>
          <Card title="Activity trail"><History entries={je.history} /></Card>
        </div>
      </div>

      <PromptModal
        open={rejecting}
        title={`Reject ${je.number}`}
        label="Reason (shown to the preparer)"
        confirmLabel="Reject"
        danger
        onClose={() => setRejecting(false)}
        onConfirm={(reason) => act('reject', 'Entry rejected', { reason })}
      />
    </div>
  );
}
