import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import {
  Button, Card, ErrorState, Loading, PageHeader, StatusPill, RiskBadge, Money, Tag, Field, Modal, PromptModal, Stepper, Avatar,
} from '../components/ui.jsx';
import { Collab, History } from '../components/Collab.jsx';
import { Icon } from '../components/icons.jsx';
import { cap, date, dateTime, money, statusLabel } from '../format.js';

const EDITABLE = ['not_started', 'in_progress', 'rejected'];

export default function ReconDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, can } = useApp();
  const { data: x, error, reload } = useApi(`/recons/${id}`);
  const [run, busy] = useAction();
  const [explanation, setExplanation] = useState('');
  const [editBal, setEditBal] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [item, setItem] = useState({ description: '', type: 'timing', amount: '', item_date: '' });

  useEffect(() => {
    if (x) setExplanation(x.explanation || '');
  }, [x?.id, x?.explanation]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!x) return <Loading />;

  const locked = x.period_status === 'locked';
  const editable = !locked && EDITABLE.includes(x.status) && can('prepare');
  const c = x.currency;
  const act = (path, msg, body) => run(async () => { await api.post(`/recons/${x.id}/${path}`, body); reload(); }, msg);

  const canReview = !locked && x.status === 'prepared' && can('review');
  const canApprove = !locked && x.status === 'reviewed' && can('approve');
  const sodReview = x.preparer_id === user.id;
  const sodApprove = x.preparer_id === user.id || x.reviewer_id === user.id;

  const stepState = (i) => {
    const order = { not_started: 1, in_progress: 2, rejected: 2, prepared: 3, reviewed: 3, certified: 4 };
    const cur = order[x.status];
    return i < cur ? 'done' : i === cur ? 'current' : 'todo';
  };

  const addItem = async () => {
    const ok = await run(() => api.post(`/recons/${x.id}/items`, item), 'Reconciling item added');
    if (ok) {
      setItem({ description: '', type: 'timing', amount: '', item_date: '' });
      reload();
    }
  };

  return (
    <div className="stack">
      <PageHeader
        back={<button className="back-link" onClick={() => navigate('/recons')}><Icon name="back" size={14} /> Reconciliations</button>}
        title={<>{x.number} {x.account_name} <StatusPill status={x.status} /></>}
        subtitle={<>{x.entity_code} · {x.period_label} · {cap(x.account_type)} · <RiskBadge risk={x.risk} /> · {cap(x.frequency)} · Owner {x.owner_name || '—'}</>}
        actions={
          <>
            {editable && (
              <Button icon="check" busy={busy} disabled={!x.within_tolerance} title={!x.within_tolerance ? 'Explain the difference with reconciling items first' : ''}
                onClick={() => act('prepare', 'Submitted for review', { explanation })}>
                Submit for review
              </Button>
            )}
            {canReview && (
              <>
                <Button variant="secondary" busy={busy} disabled={sodReview} onClick={() => setRejecting(true)}>Send back</Button>
                <Button icon="check" busy={busy} disabled={sodReview} title={sodReview ? 'Segregation of duties: you prepared this reconciliation' : ''} onClick={() => act('review', 'Marked reviewed')}>
                  Mark reviewed
                </Button>
              </>
            )}
            {canApprove && (
              <>
                <Button variant="secondary" busy={busy} disabled={x.preparer_id === user.id} onClick={() => setRejecting(true)}>Send back</Button>
                <Button icon="shield" busy={busy} disabled={sodApprove} title={sodApprove ? 'Segregation of duties: you prepared or reviewed this reconciliation' : ''} onClick={() => act('approve', 'Reconciliation certified')}>
                  Approve &amp; certify
                </Button>
              </>
            )}
          </>
        }
      />

      <Stepper
        steps={[
          { label: 'Import', sub: 'GL & source balances', state: stepState(1) },
          { label: 'Compare', sub: `Tolerance ${money(x.tolerance, c)}`, state: stepState(2) },
          { label: 'Prepare', sub: x.preparer_name ? `${x.preparer_name}` : 'Owner explains & attaches support', state: stepState(3) },
          { label: 'Certify', sub: x.approver_name ? `${x.approver_name}` : 'Reviewer & approver sign off', state: x.status === 'certified' ? 'done' : stepState(4) },
        ]}
      />

      {x.status === 'rejected' && <div className="banner banner-bad"><Icon name="alert" /> Sent back by the reviewer. See comments below, fix, and resubmit.</div>}
      {sodReview && canReview && <div className="banner banner-info"><Icon name="shield" /> You prepared this reconciliation, so someone else must review it.</div>}

      <div className="grid-main">
        <div className="stack">
          <Card title="Compare" actions={editable && <Button size="sm" variant="ghost" onClick={() => setEditBal(true)}>Edit balances</Button>}>
            <div className="compare">
              <div><span>GL balance</span><Money value={x.gl_balance} currency={c} /></div>
              <div className="op">−</div>
              <div><span>Source balance</span><Money value={x.source_balance} currency={c} /></div>
              <div className="op">=</div>
              <div><span>Variance</span><Money value={x.variance} currency={c} /></div>
              <div className="op">−</div>
              <div><span>Reconciling items</span><Money value={x.items_total} currency={c} /></div>
              <div className="op">=</div>
              <div className={`compare-result ${x.within_tolerance ? 'ok' : 'bad'}`}>
                <span>Unexplained</span>
                <Money value={x.unexplained} currency={c} />
                <small>{x.within_tolerance ? 'Within tolerance' : `Exceeds ${money(x.tolerance, c)} tolerance`}</small>
              </div>
            </div>
            {x.needs_second_look && (
              <p className="small text-warn mt-sm"><Icon name="flag" size={13} /> Variance is above the {money(x.materiality, c)} materiality threshold. An explanation is required and the reviewer should take a second look.</p>
            )}
            {x.is_bank ? (
              <p className="small mt-sm">
                <Icon name="match" size={14} /> Bank account · {x.matching?.total || 0} statement and GL lines, {x.matching?.unmatched || 0} unmatched.{' '}
                <Link to={`/matching/${x.account_id}`}>Open bank matching →</Link>
              </p>
            ) : null}
          </Card>

          <Card title="Reconciling items" subtitle="Each item explains part of the difference between GL and source (positive = GL higher)">
            {x.items.length ? (
              <div className="table-wrap">
                <table className="table compact">
                  <thead><tr><th>Description</th><th>Type</th><th>Date</th><th className="r">Amount</th><th>Added by</th><th /></tr></thead>
                  <tbody>
                    {x.items.map((i) => (
                      <tr key={i.id}>
                        <td>{i.description} {i.origin === 'matching' && <Tag tone="info">from matching</Tag>}</td>
                        <td><StatusPill status={i.type}>{statusLabel(i.type)}</StatusPill></td>
                        <td>{i.item_date ? date(i.item_date) : '—'}</td>
                        <td className="r"><Money value={i.amount} currency={c} /></td>
                        <td className="small">{i.created_by_name}</td>
                        <td className="r">
                          {editable && (
                            <button className="icon-btn sm" aria-label="Remove item" onClick={() => run(async () => { await api.del(`/recons/${x.id}/items/${i.id}`); reload(); }, 'Item removed')}>
                              <Icon name="trash" size={15} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={3}>Total</td><td className="r"><Money value={x.items_total} currency={c} /></td><td colSpan={2} /></tr></tfoot>
                </table>
              </div>
            ) : (
              <p className="muted small">No reconciling items.</p>
            )}
            {editable && (
              <div className="item-form">
                <input placeholder="Description, e.g. Deposit in transit" value={item.description} onChange={(e) => setItem({ ...item, description: e.target.value })} />
                <select value={item.type} onChange={(e) => setItem({ ...item, type: e.target.value })}>
                  <option value="timing">Timing</option>
                  <option value="adjustment">Adjustment</option>
                  <option value="exception">Exception</option>
                </select>
                <input type="date" value={item.item_date} onChange={(e) => setItem({ ...item, item_date: e.target.value })} />
                <input placeholder="Amount" inputMode="decimal" value={item.amount} onChange={(e) => setItem({ ...item, amount: e.target.value })} />
                <Button size="sm" icon="plus" busy={busy} disabled={!item.description || !item.amount} onClick={addItem}>Add</Button>
              </div>
            )}
          </Card>

          <Card title="Preparer's explanation">
            {editable ? (
              <textarea rows={3} value={explanation} placeholder="Summarise what makes up the balance and how the variance is explained…" onChange={(e) => setExplanation(e.target.value)} />
            ) : (
              <p>{x.explanation || <span className="muted">No explanation provided.</span>}</p>
            )}
          </Card>

          <Collab ownerType="recon" ownerId={x.id} locked={locked} />
        </div>

        <div className="stack">
          <Card title="Sign-offs">
            <ul className="signoffs">
              <SignOff role="Preparer" name={x.preparer_name} at={x.prepared_at} />
              <SignOff role="Reviewer" name={x.reviewer_name} at={x.reviewed_at} />
              <SignOff role="Approver" name={x.approver_name} at={x.approved_at} />
            </ul>
            <p className="muted small mt-sm">Each step must be a different person. Certification history is retained in the audit trail.</p>
          </Card>
          <Card title="Activity trail">
            <History entries={x.history} />
          </Card>
        </div>
      </div>

      {editBal && <BalanceModal recon={x} onClose={() => setEditBal(false)} onSaved={reload} />}
      <PromptModal
        open={rejecting}
        title="Send back to preparer"
        label="What needs to change?"
        confirmLabel="Send back"
        danger
        onClose={() => setRejecting(false)}
        onConfirm={(reason) => act('reject', 'Sent back to preparer', { reason })}
      />
    </div>
  );
}

function SignOff({ role, name, at }) {
  return (
    <li className={name ? 'done' : ''}>
      {name ? <Avatar name={name} size={26} /> : <span className="avatar empty" />}
      <div>
        <div className="small muted">{role}</div>
        <div>{name || 'Pending'}</div>
      </div>
      <div className="small muted r">{at ? dateTime(at) : ''}</div>
    </li>
  );
}

function BalanceModal({ recon, onClose, onSaved }) {
  const [run, busy] = useAction();
  const [gl, setGl] = useState(String(recon.gl_balance));
  const [src, setSrc] = useState(String(recon.source_balance));
  const save = async () => {
    const ok = await run(() => api.put(`/recons/${recon.id}/balances`, { gl_balance: gl, source_balance: src }), 'Balances updated');
    if (ok) {
      onSaved();
      onClose();
    }
  };
  return (
    <Modal open title="Edit balances" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={save}>Save</Button></>}>
      <p className="small muted">Manual override of imported balances. The change is recorded in the audit trail.</p>
      <div className="form-grid">
        <Field label={`GL balance (${recon.currency})`}><input inputMode="decimal" value={gl} onChange={(e) => setGl(e.target.value)} /></Field>
        <Field label={`Source balance (${recon.currency})`}><input inputMode="decimal" value={src} onChange={(e) => setSrc(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
