import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useApi } from '../hooks.js';
import { Card, ErrorState, Loading, PageHeader, Stat, StatusPill, Tag, Empty, Button } from '../components/ui.jsx';
import { BarChart, ProgressBar, StackedBar, Ring } from '../components/charts.jsx';
import { Icon } from '../components/icons.jsx';
import { dateShort, money } from '../format.js';

const RECON_SEGMENTS = [
  ['certified', 'Certified'],
  ['reviewed', 'Reviewed'],
  ['prepared', 'Prepared'],
  ['in_progress', 'In progress'],
  ['not_started', 'Not started'],
  ['rejected', 'Sent back'],
];

export default function Dashboard() {
  const { periodId, entityId, user, meta } = useApp();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(periodId ? `/dashboard?period_id=${periodId}${entityId ? `&entity_id=${entityId}` : ''}` : null);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const { period, tasks, recons, matching, journals, trend, byEntity, myWork } = data;
  const pct = tasks.total ? Math.round((tasks.done / tasks.total) * 100) : 0;
  const lastDays = trend.length ? trend[trend.length - 1].days_to_close : null;
  const entityCount = entityId ? 1 : meta.entities.length;
  const myCount = myWork.tasks.length + myWork.recons.length + myWork.journals.length;

  return (
    <div className={`stack ${loading ? 'is-loading' : ''}`}>
      <PageHeader
        title={`${period.label} close`}
        subtitle={`${entityCount} ${entityCount === 1 ? 'entity' : 'entities'} · ${tasks.done} of ${tasks.total} tasks (${pct}%) · ${tasks.bottlenecks.length} bottleneck${tasks.bottlenecks.length === 1 ? '' : 's'}`}
        actions={<Button variant="secondary" icon="close" onClick={() => navigate('/close')}>Open close calendar</Button>}
      />

      <div className="stats">
        <Stat label="Close progress" value={`${pct}%`} sub={`${tasks.done}/${tasks.total} tasks · ${tasks.overdue} overdue`} tone={tasks.overdue ? 'warn' : 'ok'} onClick={() => navigate('/close')} />
        <Stat label="Reconciliations certified" value={`${recons.certified}/${recons.total}`} sub={`${recons.highRiskOpen} high-risk open · ${recons.overTolerance} over tolerance`} tone={recons.overTolerance ? 'warn' : 'ok'} onClick={() => navigate('/recons')} />
        <Stat label="Bank lines to clear" value={matching.unmatched + matching.review} sub={`${matching.matched}/${matching.lines} matched · ${matching.review} to review`} tone={matching.unmatched ? 'warn' : 'ok'} onClick={() => navigate('/matching')} />
        <Stat label="Journals in approval" value={journals.pending + journals.approved} sub={`${journals.pending} awaiting sign-off · ${journals.approved} to post`} onClick={() => navigate('/journals')} />
        <Stat label="Days to close (last period)" value={lastDays ?? '—'} sub={trend.length > 1 ? `${trend[0].days_to_close} → ${lastDays} over ${trend.length} periods` : 'No locked periods yet'} tone="ok" />
      </div>

      <div className="grid-2">
        <div className="stack">
          <Card title="Progress by entity" subtitle="Tasks complete in this period">
            <div className="entity-progress">
              {byEntity.map((e) => (
                <div key={e.entity_id} className="ep-row">
                  <div className="ep-name">
                    <strong>{e.code}</strong> <span className="muted">{e.name}</span>
                  </div>
                  <ProgressBar value={e.done} max={e.total} tone={e.overdue ? 'warn' : 'primary'} />
                  <div className="ep-count num">
                    {e.done}/{e.total}
                    {e.overdue > 0 && <Tag tone="bad">{e.overdue} late</Tag>}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Bottlenecks" subtitle="Overdue tasks that are holding up downstream work">
            {tasks.bottlenecks.length ? (
              <ul className="list">
                {tasks.bottlenecks.map((b) => (
                  <li key={b.id} className="list-row clickable" onClick={() => navigate(`/close?task=${b.id}`)}>
                    <Icon name="alert" className="text-bad" />
                    <div className="grow">
                      <div><strong>{b.name}</strong> <span className="muted">· {b.entity_code}</span></div>
                      <div className="muted small">
                        {b.owner_name} · due {dateShort(b.due_date)} · blocks {b.open_dependents} task{b.open_dependents === 1 ? '' : 's'}
                      </div>
                    </div>
                    <Tag tone="bad">Overdue</Tag>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="check" title="No bottlenecks">Everything due so far is on track.</Empty>
            )}
          </Card>

          <Card title="Days to close" subtitle="Business days from period end to lock">
            <BarChart data={trend.map((t) => ({ label: t.label.split(' ')[0], value: t.days_to_close }))} format={(v) => `${v}d`} />
          </Card>
        </div>

        <div className="stack">
          <Card title="My work" subtitle={myCount ? `${myCount} item${myCount === 1 ? '' : 's'} need you` : undefined}>
            {myCount === 0 ? (
              <Empty icon="check" title="You're all caught up">{user.role === 'auditor' ? 'Auditor access is read-only.' : 'Nothing is waiting on you.'}</Empty>
            ) : (
              <ul className="list">
                {myWork.tasks.map((t) => (
                  <li key={`t${t.id}`} className="list-row clickable" onClick={() => navigate(`/close?task=${t.id}`)}>
                    <Icon name="close" />
                    <div className="grow">
                      <div>{t.name} <span className="muted">· {t.entity_code}</span></div>
                      <div className="muted small">Task · due {dateShort(t.due_date)}{t.blocked ? ' · blocked' : ''}</div>
                    </div>
                    {t.overdue ? <Tag tone="bad">Overdue</Tag> : <StatusPill status={t.status} />}
                  </li>
                ))}
                {myWork.recons.map((x) => (
                  <li key={`r${x.id}${x.action}`} className="list-row clickable" onClick={() => navigate(`/recons/${x.id}`)}>
                    <Icon name="recon" />
                    <div className="grow">
                      <div>{x.number} {x.account_name} <span className="muted">· {x.entity_code}</span></div>
                      <div className="muted small">Reconciliation · {x.action.toLowerCase()}</div>
                    </div>
                    <Tag tone="info">{x.action}</Tag>
                  </li>
                ))}
                {myWork.journals.map((j) => (
                  <li key={`j${j.id}${j.action}`} className="list-row clickable" onClick={() => navigate(`/journals/${j.id}`)}>
                    <Icon name="journal" />
                    <div className="grow">
                      <div>{j.number} {j.description} <span className="muted">· {j.entity_code}</span></div>
                      <div className="muted small">Journal · {money(j.total)}</div>
                    </div>
                    <Tag tone={j.action === 'Fix' ? 'bad' : 'info'}>{j.action}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Reconciliation status" actions={<Link to="/recons" className="small">View all</Link>}>
            <StackedBar
              segments={RECON_SEGMENTS.map(([key, label]) => ({ key, label, value: recons.byStatus[key] || 0 }))}
              onSelect={(key) => navigate(`/recons?status=${key}`)}
            />
            <p className="muted small mt">Total unexplained differences: <strong className="num">{money(recons.unexplainedTotal)}</strong> (absolute, all currencies)</p>
          </Card>

          <Card title="Lock readiness" subtitle={period.status === 'locked' ? 'This period is certified and locked' : 'Sign-offs gate the period lock'}>
            {period.status === 'locked' ? (
              <div className="row gap">
                <Ring pct={100} />
                <div>Locked with {period.days_to_close} days to close.</div>
              </div>
            ) : period.blockers.length ? (
              <ul className="blockers">
                {period.blockers.map((b) => (
                  <li key={b}><Icon name="lock" size={14} /> {b}</li>
                ))}
              </ul>
            ) : (
              <div className="row gap"><Icon name="check" className="text-ok" /> Ready to lock. The CFO can certify and lock from the close page.</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
