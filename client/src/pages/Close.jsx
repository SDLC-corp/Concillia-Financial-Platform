import { useMemo, useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import {
  Button, Card, ErrorState, Loading, PageHeader, StatusPill, Tag, Modal, Field, Segmented, PromptModal, Empty, Avatar,
} from '../components/ui.jsx';
import { ProgressBar } from '../components/charts.jsx';
import { Collab } from '../components/Collab.jsx';
import { Icon } from '../components/icons.jsx';
import { date, dateShort, dateTime, wdLabel } from '../format.js';

export default function Close() {
  const app = useApp();
  const { periodId, entityId, user, can, meta, loadMeta, period } = app;
  const [params, setParams] = useSearchParams();
  const tasksQ = useApi(periodId ? `/close/tasks?period_id=${periodId}${entityId ? `&entity_id=${entityId}` : ''}` : null);
  const periodQ = useApi(periodId ? `/periods/${periodId}` : null);
  const [view, setView] = useState('timeline');
  const [filter, setFilter] = useState('all');
  const [mine, setMine] = useState(false);
  const [adding, setAdding] = useState(false);
  const [reopenAsk, setReopenAsk] = useState(false);
  const [run, busy] = useAction();

  const openTaskId = Number(params.get('task')) || null;
  const setOpenTask = (id) => {
    const p = new URLSearchParams(params);
    if (id) p.set('task', id);
    else p.delete('task');
    setParams(p, { replace: true });
  };

  const tasks = tasksQ.data || [];
  const visible = useMemo(
    () =>
      tasks.filter((t) => {
        if (mine && t.owner_id !== user.id) return false;
        if (filter === 'open') return t.status !== 'done';
        if (filter === 'overdue') return t.overdue;
        if (filter === 'unsigned') return t.status === 'done' && !t.signed_off_by;
        return true;
      }),
    [tasks, filter, mine, user.id],
  );

  if (tasksQ.error) return <ErrorState error={tasksQ.error} onRetry={tasksQ.reload} />;
  if (!tasksQ.data || !periodQ.data) return <Loading />;

  const p = periodQ.data;
  const done = tasks.filter((t) => t.status === 'done').length;
  const reload = () => {
    tasksQ.reload();
    periodQ.reload();
  };
  const pending = p.reopenRequests.find((r) => r.status === 'pending');

  const lock = () =>
    run(async () => {
      await api.post(`/periods/${p.id}/lock`);
      await loadMeta();
      reload();
    }, `${p.label} certified and locked`);

  const openNext = () =>
    run(async () => {
      const np = await api.post('/periods');
      await loadMeta();
      app.setPeriodId(np.id);
      return np;
    }, (np) => `${np.label} opened: ${np.tasks} tasks, ${np.recons} reconciliations`);

  const decide = (approve) =>
    run(async () => {
      await api.post(`/periods/reopen-requests/${pending.id}/decide`, { approve });
      await loadMeta();
      reload();
    }, approve ? 'Period reopened' : 'Reopen request denied');

  const latest = meta.periods[0]?.id === p.id;
  const openTask = tasks.find((t) => t.id === openTaskId);

  return (
    <div className={`stack ${tasksQ.loading ? 'is-loading' : ''}`}>
      <PageHeader
        title={`${p.label} close`}
        subtitle={`Period ${date(p.start_date)} – ${date(p.end_date)} · ${done} of ${tasks.length} tasks complete`}
        actions={
          <>
            {can('manage_close') && latest && (
              <Button variant="secondary" icon="plus" busy={busy} onClick={openNext}>Open next period</Button>
            )}
            {can('manage_close') && p.status === 'open' && tasks.length > 0 && (
              <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add task</Button>
            )}
            {p.status === 'open' && can('lock') && (
              <Button icon="lock" busy={busy} disabled={p.blockers.length > 0} title={p.blockers.join('\n')} onClick={lock}>
                Certify &amp; lock period
              </Button>
            )}
            {p.status === 'locked' && can('manage_close') && !pending && (
              <Button variant="secondary" icon="unlock" onClick={() => setReopenAsk(true)}>Request reopen</Button>
            )}
          </>
        }
      />

      {p.status === 'locked' && (
        <div className="banner banner-info">
          <Icon name="lock" /> Locked by {app.userName(p.locked_by)} on {dateTime(p.locked_at)} · {p.days_to_close} days to close. Changes require an approved reopen.
        </div>
      )}
      {pending && (
        <div className="banner banner-warn">
          <Icon name="unlock" />
          <div className="grow">
            Reopen requested by <strong>{pending.requested_by_name}</strong>: “{pending.reason}”
          </div>
          {can('lock') && pending.requested_by !== user.id && (
            <div className="row gap-sm">
              <Button size="sm" variant="secondary" busy={busy} onClick={() => decide(false)}>Deny</Button>
              <Button size="sm" busy={busy} onClick={() => decide(true)}>Approve reopen</Button>
            </div>
          )}
        </div>
      )}

      <div className="grid-close">
        <Card
          flush
          title="Close calendar"
          actions={
            <>
              <Segmented
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'open', label: 'Open' },
                  { value: 'overdue', label: 'Overdue' },
                  { value: 'unsigned', label: 'Needs sign-off' },
                ]}
              />
              <label className="check">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My tasks
              </label>
              <Segmented value={view} onChange={setView} options={[{ value: 'timeline', label: 'Timeline' }, { value: 'list', label: 'List' }]} />
            </>
          }
        >
          {tasks.length === 0 ? (
            <Empty icon="close" title="No close tasks for this period">
              {can('manage_close') && p.status === 'open' && (
                <Button className="mt" onClick={() => run(async () => { await api.post('/close/generate', { period_id: p.id }); reload(); }, 'Close tasks generated')}>
                  Generate from template
                </Button>
              )}
            </Empty>
          ) : visible.length === 0 ? (
            <Empty icon="check" title="No tasks match this filter" />
          ) : view === 'timeline' ? (
            <Timeline tasks={visible} onOpen={setOpenTask} />
          ) : (
            <TaskTable tasks={visible} onOpen={setOpenTask} />
          )}
          <div className="legend-row small muted">
            <span><span className="swatch swatch-critical" /> Critical path</span>
            <span><span className="swatch swatch-bottleneck" /> Bottleneck</span>
            <span><Icon name="lock" size={12} /> Blocked by a dependency</span>
          </div>
        </Card>

        <div className="stack">
          <Card title="Lock readiness">
            <ProgressBar value={done} max={tasks.length} />
            <p className="small muted mt-sm">{done}/{tasks.length} tasks · {tasks.filter((t) => t.signed_off_by).length} signed off</p>
            {p.status === 'locked' ? (
              <p className="small"><Icon name="check" size={14} className="text-ok" /> Locked</p>
            ) : p.blockers.length ? (
              <ul className="blockers">{p.blockers.map((b) => <li key={b}><Icon name="lock" size={14} /> {b}</li>)}</ul>
            ) : (
              <p className="small text-ok">All sign-offs complete. Ready to lock.</p>
            )}
          </Card>
          <Card title="Late and blocked">
            {tasks.filter((t) => t.overdue).length === 0 ? (
              <p className="muted small">Nothing overdue.</p>
            ) : (
              <ul className="list compact">
                {tasks.filter((t) => t.overdue).map((t) => (
                  <li key={t.id} className="list-row clickable" onClick={() => setOpenTask(t.id)}>
                    <div className="grow">
                      <div className="small"><strong>{t.name}</strong></div>
                      <div className="muted small">{t.entity_code} · {t.owner_name} · due {dateShort(t.due_date)}</div>
                    </div>
                    {t.bottleneck ? <Tag tone="bad">Bottleneck</Tag> : <Tag tone="warn">Late</Tag>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {openTask && <TaskModal task={openTask} all={tasks} onClose={() => setOpenTask(null)} onChange={reload} locked={period?.status === 'locked'} />}
      {adding && <AddTaskModal period={p} tasks={tasks} onClose={() => setAdding(false)} onSaved={reload} />}
      <PromptModal
        open={reopenAsk}
        title={`Request reopen of ${p.label}`}
        label="Reason (recorded in the audit trail)"
        placeholder="e.g. Late vendor invoice requires an accrual adjustment"
        confirmLabel="Submit request"
        minLength={10}
        onClose={() => setReopenAsk(false)}
        onConfirm={(reason) => run(async () => { await api.post(`/periods/${p.id}/reopen-requests`, { reason }); reload(); }, 'Reopen requested. A CFO or admin must approve it.')}
      />
    </div>
  );
}

function TaskCard({ t, onOpen }) {
  return (
    <button className={`task-card ${t.critical ? 'critical' : ''} ${t.bottleneck ? 'bottleneck' : ''} status-${t.status}`} onClick={() => onOpen(t.id)}>
      <div className="task-card-top">
        <span className="task-entity">{t.entity_code}</span>
        <StatusPill status={t.status} />
      </div>
      <div className="task-name">{t.name}</div>
      <div className="task-meta">
        <span title={t.owner_name}><Avatar name={t.owner_name || '?'} size={18} /> {t.owner_name?.split(' ')[0] || 'Unassigned'}</span>
        <span className="row gap-xs">
          {t.blocked && <Icon name="lock" size={12} title="Blocked" />}
          {t.overdue && <Tag tone="bad">Late</Tag>}
          {t.status === 'done' && (t.signed_off_by ? <Icon name="check" size={14} className="text-ok" title="Signed off" /> : <Tag tone="warn">Sign-off</Tag>)}
        </span>
      </div>
    </button>
  );
}

function Timeline({ tasks, onOpen }) {
  const days = [...new Set(tasks.map((t) => t.wd_offset))].sort((a, b) => a - b);
  return (
    <div className="timeline-board">
      {days.map((wd) => {
        const col = tasks.filter((t) => t.wd_offset === wd);
        return (
          <div key={wd} className="tl-col">
            <div className="tl-head">
              <strong>{wdLabel(wd)}</strong>
              <span className="muted small">{dateShort(col[0].due_date)}</span>
              <span className="muted small">{col.filter((t) => t.status === 'done').length}/{col.length}</span>
            </div>
            {col.map((t) => <TaskCard key={t.id} t={t} onOpen={onOpen} />)}
          </div>
        );
      })}
    </div>
  );
}

function TaskTable({ tasks, onOpen }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>Day</th><th>Task</th><th>Entity</th><th>Owner</th><th>Due</th><th>Status</th><th>Sign-off</th></tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.id} className={`clickable ${t.critical ? 'row-critical' : ''}`} onClick={() => onOpen(t.id)}>
              <td className="mono">{wdLabel(t.wd_offset)}</td>
              <td>
                {t.name} <span className="muted small">· {t.category}</span>
                {t.blocked && <Icon name="lock" size={12} className="ml-xs" title="Blocked" />}
                {t.bottleneck && <Tag tone="bad">Bottleneck</Tag>}
              </td>
              <td>{t.entity_code}</td>
              <td>{t.owner_name || '—'}</td>
              <td className={t.overdue ? 'text-bad' : ''}>{dateShort(t.due_date)}</td>
              <td><StatusPill status={t.status} /></td>
              <td>{t.signed_off_by_name || (t.status === 'done' ? <Tag tone="warn">Pending</Tag> : '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskModal({ task: t, all, onClose, onChange, locked }) {
  const { user, can, meta } = useApp();
  const [run, busy] = useAction();
  const [notes, setNotes] = useState(t.notes || '');
  useEffect(() => setNotes(t.notes || ''), [t.id, t.notes]);
  const isOwner = t.owner_id === user.id;
  const canEdit = !locked && (isOwner || can('manage_close')) && user.role !== 'auditor';
  const deps = t.deps.map((id) => all.find((x) => x.id === id)).filter(Boolean);
  const dependents = all.filter((x) => x.deps.includes(t.id));

  const setStatus = (status) => run(async () => { await api.post(`/close/tasks/${t.id}/status`, { status }); onChange(); }, 'Task updated');
  const signOff = () => run(async () => { await api.post(`/close/tasks/${t.id}/signoff`); onChange(); }, 'Signed off');
  const save = (body) => run(async () => { await api.patch(`/close/tasks/${t.id}`, body); onChange(); }, 'Saved');

  return (
    <Modal open title={t.name} onClose={onClose} width={760}>
      <div className="task-detail">
        <div className="kv-grid">
          <div><span>Entity</span>{t.entity_code} · {t.entity_name}</div>
          <div><span>Category</span>{t.category}</div>
          <div><span>Due</span>{wdLabel(t.wd_offset)} · {date(t.due_date)} {t.overdue && <Tag tone="bad">Overdue</Tag>}</div>
          <div><span>Status</span><StatusPill status={t.status} /> {t.critical && <Tag tone="ok">Critical path</Tag>}</div>
          <div>
            <span>Owner</span>
            {can('manage_close') && !locked ? (
              <select value={t.owner_id || ''} onChange={(e) => save({ owner_id: Number(e.target.value) })}>
                {meta.users.filter((u) => u.active && u.role !== 'auditor').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            ) : (t.owner_name || 'Unassigned')}
          </div>
          <div><span>Completed</span>{t.completed_by_name ? `${t.completed_by_name} · ${dateTime(t.completed_at)}` : '—'}</div>
          <div><span>Signed off</span>{t.signed_off_by_name ? `${t.signed_off_by_name} · ${dateTime(t.signed_off_at)}` : '—'}</div>
        </div>

        <div className="row gap-sm wrap mt">
          {canEdit && t.status === 'not_started' && <Button icon="play" busy={busy} disabled={t.blocked} onClick={() => setStatus('in_progress')}>Start</Button>}
          {canEdit && t.status !== 'done' && <Button icon="check" busy={busy} disabled={t.blocked} onClick={() => setStatus('done')}>Mark complete</Button>}
          {canEdit && t.status === 'done' && !t.signed_off_by && <Button variant="secondary" busy={busy} onClick={() => setStatus('in_progress')}>Reopen task</Button>}
          {!locked && can('review') && t.status === 'done' && !t.signed_off_by && (
            <Button icon="shield" busy={busy} disabled={t.completed_by === user.id} title={t.completed_by === user.id ? 'Segregation of duties: someone else must sign off' : ''} onClick={signOff}>
              Sign off
            </Button>
          )}
        </div>
        {t.blocked && <p className="small text-warn mt-sm"><Icon name="lock" size={12} /> Waiting on dependencies to finish first.</p>}

        <div className="grid-2 mt">
          <div>
            <h4>Depends on</h4>
            {deps.length ? (
              <ul className="dep-list">
                {deps.map((d) => <li key={d.id}><StatusPill status={d.status} /> {d.name} <span className="muted small">· {d.entity_code}</span></li>)}
              </ul>
            ) : <p className="muted small">No dependencies.</p>}
          </div>
          <div>
            <h4>Unblocks</h4>
            {dependents.length ? (
              <ul className="dep-list">
                {dependents.map((d) => <li key={d.id}><StatusPill status={d.status} /> {d.name} <span className="muted small">· {d.entity_code}</span></li>)}
              </ul>
            ) : <p className="muted small">Nothing downstream.</p>}
          </div>
        </div>

        <Field label="Notes" className="mt">
          <textarea rows={2} value={notes} disabled={!canEdit} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {canEdit && notes !== (t.notes || '') && <Button size="sm" busy={busy} onClick={() => save({ notes })}>Save notes</Button>}

        <div className="mt">
          <Collab ownerType="task" ownerId={t.id} locked={locked} />
        </div>
      </div>
    </Modal>
  );
}

function AddTaskModal({ period, tasks, onClose, onSaved }) {
  const { meta, entityId } = useApp();
  const [run, busy] = useAction();
  const [f, setF] = useState({ entity_id: entityId || meta.entities[0]?.id, name: '', category: 'Ad hoc', owner_id: '', wd_offset: 3, depends_on: [] });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const ok = await run(() => api.post('/close/tasks', { ...f, period_id: period.id, owner_id: Number(f.owner_id) || null, depends_on: f.depends_on.map(Number) }), 'Task added');
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Modal
      open
      title="Add close task"
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!f.name.trim()} onClick={save}>Add task</Button></>}
    >
      <div className="form-grid">
        <Field label="Task name" className="span-2"><input value={f.name} onChange={set('name')} placeholder="e.g. Review lease modification" /></Field>
        <Field label="Entity">
          <select value={f.entity_id} onChange={set('entity_id')}>{meta.entities.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}</select>
        </Field>
        <Field label="Owner">
          <select value={f.owner_id} onChange={set('owner_id')}>
            <option value="">Unassigned</option>
            {meta.users.filter((u) => u.active && u.role !== 'auditor').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Workday" hint="Negative = before period end (WD-2), positive = after (WD3)">
          <input type="number" value={f.wd_offset} onChange={set('wd_offset')} />
        </Field>
        <Field label="Category"><input value={f.category} onChange={set('category')} /></Field>
        <Field label="Depends on" className="span-2" hint="Hold Ctrl/Cmd to select several">
          <select multiple size={6} value={f.depends_on} onChange={(e) => setF({ ...f, depends_on: [...e.target.selectedOptions].map((o) => o.value) })}>
            {tasks.filter((t) => String(t.entity_id) === String(f.entity_id) || t.entity_id === meta.entities[0]?.id).map((t) => (
              <option key={t.id} value={t.id}>{wdLabel(t.wd_offset)} · {t.entity_code} · {t.name}</option>
            ))}
          </select>
        </Field>
      </div>
    </Modal>
  );
}
