import { useState } from 'react';
import { useApp } from '../app-context.jsx';
import { useApi, useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Field, Loading, Modal, PageHeader, RiskBadge, Tabs, Tag, Empty } from '../components/ui.jsx';
import { cap, money, wdLabel } from '../format.js';

export default function Admin() {
  const { can } = useApp();
  const [tab, setTab] = useState('users');
  if (!can('configure')) return <Empty icon="shield" title="Administrators only" />;
  return (
    <div className="stack">
      <PageHeader title="Administration" subtitle="Configure users, entities, accounts and the close template without code. Every change is logged." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'users', label: 'Users & access' },
          { value: 'entities', label: 'Entities' },
          { value: 'accounts', label: 'Accounts' },
          { value: 'template', label: 'Close template' },
        ]}
      />
      {tab === 'users' && <Users />}
      {tab === 'entities' && <Entities />}
      {tab === 'accounts' && <Accounts />}
      {tab === 'template' && <Template />}
    </div>
  );
}

// ---------------- users ----------------
function Users() {
  const { meta, loadMeta } = useApp();
  const { data, error, reload } = useApi('/admin/users');
  const [edit, setEdit] = useState(null);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const ent = (ids) => (ids.length ? ids.map((i) => meta.entities.find((e) => e.id === i)?.code).join(', ') : 'All entities');
  return (
    <Card flush title="Users" actions={<Button icon="plus" size="sm" onClick={() => setEdit({})}>Add user</Button>}>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Entity access</th><th>Status</th></tr></thead>
          <tbody>
            {data.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => setEdit(u)}>
                <td><strong>{u.name}</strong><div className="muted small">{u.title}</div></td>
                <td>{u.email}</td>
                <td>{meta.roleLabels[u.role]}</td>
                <td>{ent(u.entity_ids)}{u.role === 'auditor' && u.period_ids.length ? <span className="muted small"> · {u.period_ids.length} period(s)</span> : null}</td>
                <td>{u.active ? <Tag tone="ok">Active</Tag> : <Tag tone="neutral">Disabled</Tag>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserModal user={edit} onClose={() => setEdit(null)} onSaved={() => { reload(); loadMeta(); }} />}
    </Card>
  );
}

function UserModal({ user, onClose, onSaved }) {
  const { meta } = useApp();
  const [run, busy] = useAction();
  const isNew = !user.id;
  const [f, setF] = useState({
    name: user.name || '', email: user.email || '', title: user.title || '', role: user.role || 'preparer', password: '',
    active: user.active ?? 1, entity_ids: user.entity_ids || [], period_ids: user.period_ids || [],
  });
  const toggle = (k, id) => setF({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] });
  const save = async () => {
    const body = { ...f, active: !!f.active, password: f.password || undefined };
    const ok = await run(() => (isNew ? api.post('/admin/users', body) : api.put(`/admin/users/${user.id}`, body)), isNew ? 'User created' : 'User updated');
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Modal open width={640} title={isNew ? 'Add user' : `Edit ${user.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Full name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Work email"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Title"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Role">
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            {Object.entries(meta.roleLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={isNew ? 'Password' : 'Reset password'} hint={isNew ? 'At least 8 characters' : 'Leave blank to keep the current password'}>
          <input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <Field label="Status">
          <label className="check pad-y"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </Field>
        <Field label="Entity access" hint="None selected = all entities" className="span-2">
          <div className="check-grid">
            {meta.entities.map((e) => (
              <label key={e.id} className="check"><input type="checkbox" checked={f.entity_ids.includes(e.id)} onChange={() => toggle('entity_ids', e.id)} /> {e.code} · {e.name}</label>
            ))}
          </div>
        </Field>
        {f.role === 'auditor' && (
          <Field label="Auditor period scope" hint="None selected = all periods" className="span-2">
            <div className="check-grid">
              {meta.periods.map((p) => (
                <label key={p.id} className="check"><input type="checkbox" checked={f.period_ids.includes(p.id)} onChange={() => toggle('period_ids', p.id)} /> {p.label}</label>
              ))}
            </div>
          </Field>
        )}
      </div>
    </Modal>
  );
}

// ---------------- entities ----------------
function Entities() {
  const { meta, loadMeta, userName } = useApp();
  const [edit, setEdit] = useState(null);
  return (
    <Card flush title="Legal entities" actions={<Button icon="plus" size="sm" onClick={() => setEdit({})}>Add entity</Button>}>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Code</th><th>Name</th><th>Currency</th><th>Parent</th><th className="r">Ownership</th><th>Default task owner</th></tr></thead>
          <tbody>
            {meta.entities.map((e) => (
              <tr key={e.id} className="clickable" onClick={() => setEdit(e)}>
                <td className="mono">{e.code}</td>
                <td>{e.name}</td>
                <td>{e.currency}</td>
                <td>{meta.entities.find((p) => p.id === e.parent_id)?.code || <Tag tone="info">Parent</Tag>}</td>
                <td className="r">{e.ownership_pct}%{e.ownership_pct < 100 && <span className="muted small"> · {100 - e.ownership_pct}% NCI</span>}</td>
                <td>{userName(e.owner_id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <EntityModal entity={edit} onClose={() => setEdit(null)} onSaved={loadMeta} />}
    </Card>
  );
}

function EntityModal({ entity, onClose, onSaved }) {
  const { meta } = useApp();
  const [run, busy] = useAction();
  const isNew = !entity.id;
  const [f, setF] = useState({
    code: entity.code || '', name: entity.name || '', currency: entity.currency || 'USD',
    parent_id: entity.parent_id || '', ownership_pct: entity.ownership_pct ?? 100, owner_id: entity.owner_id || '',
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const body = { ...f, parent_id: Number(f.parent_id) || null, owner_id: Number(f.owner_id) || null, ownership_pct: Number(f.ownership_pct) };
    const ok = await run(() => (isNew ? api.post('/admin/entities', body) : api.put(`/admin/entities/${entity.id}`, body)), 'Entity saved');
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Modal open title={isNew ? 'Add entity' : `Edit ${entity.code}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Code"><input value={f.code} disabled={!isNew} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Currency"><input value={f.currency} disabled={!isNew} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></Field>
        <Field label="Name" className="span-2"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Parent entity">
          <select value={f.parent_id} onChange={set('parent_id')}>
            <option value="">None (group parent)</option>
            {meta.entities.filter((e) => e.id !== entity.id).map((e) => <option key={e.id} value={e.id}>{e.code}</option>)}
          </select>
        </Field>
        <Field label="Ownership %"><input type="number" min="0" max="100" value={f.ownership_pct} onChange={set('ownership_pct')} /></Field>
        <Field label="Default task owner" className="span-2">
          <select value={f.owner_id} onChange={set('owner_id')}>
            <option value="">—</option>
            {meta.users.filter((u) => u.role !== 'auditor').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

// ---------------- accounts ----------------
function Accounts() {
  const { meta, loadMeta, userName } = useApp();
  const [entity, setEntity] = useState('');
  const [edit, setEdit] = useState(null);
  const rows = meta.accounts.filter((a) => !entity || a.entity_id === Number(entity));
  return (
    <Card flush title="Chart of accounts" actions={<Button icon="plus" size="sm" onClick={() => setEdit({ entity_id: Number(entity) || meta.entities[0]?.id })}>Add account</Button>}>
      <div className="toolbar">
        <select value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">All entities</option>
          {meta.entities.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
        </select>
        <span className="muted small grow-right">Risk sets frequency; materiality sets which variances need a second look.</span>
      </div>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Entity</th><th>Account</th><th>Type</th><th>Risk</th><th>Frequency</th><th className="r">Materiality</th><th className="r">Tolerance</th><th>Owner</th><th>Recon</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="clickable" onClick={() => setEdit(a)}>
                <td>{a.entity_code}</td>
                <td><span className="mono">{a.number}</span> {a.name} {a.is_bank ? <Tag tone="info">Bank</Tag> : null}</td>
                <td>{cap(a.type)}</td>
                <td><RiskBadge risk={a.risk} /></td>
                <td>{cap(a.frequency)}</td>
                <td className="r num">{money(a.materiality, a.currency)}</td>
                <td className="r num">{money(a.tolerance, a.currency)}</td>
                <td>{userName(a.owner_id)}</td>
                <td>{a.recon_required ? <Tag tone="ok">Required</Tag> : <span className="muted small">No</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <AccountModal account={edit} onClose={() => setEdit(null)} onSaved={loadMeta} />}
    </Card>
  );
}

function AccountModal({ account, onClose, onSaved }) {
  const { meta } = useApp();
  const [run, busy] = useAction();
  const isNew = !account.id;
  const [f, setF] = useState({
    entity_id: account.entity_id, number: account.number || '', name: account.name || '', type: account.type || 'asset',
    risk: account.risk || 'medium', frequency: account.frequency || 'monthly', materiality: account.materiality ?? 5000,
    tolerance: account.tolerance ?? 1, owner_id: account.owner_id || '', is_bank: !!account.is_bank, recon_required: account.recon_required ?? 1,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const body = { ...f, owner_id: Number(f.owner_id) || null, recon_required: !!f.recon_required };
    const ok = await run(() => (isNew ? api.post('/admin/accounts', body) : api.put(`/admin/accounts/${account.id}`, body)), 'Account saved');
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Modal open width={640} title={isNew ? 'Add account' : `Edit ${account.entity_code} ${account.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Entity">
          <select value={f.entity_id} disabled={!isNew} onChange={set('entity_id')}>
            {meta.entities.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
          </select>
        </Field>
        <Field label="Account number"><input value={f.number} onChange={set('number')} /></Field>
        <Field label="Name" className="span-2"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Type">
          <select value={f.type} onChange={set('type')}>{['asset', 'liability', 'equity', 'revenue', 'expense'].map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select>
        </Field>
        <Field label="Owner">
          <select value={f.owner_id} onChange={set('owner_id')}>
            <option value="">—</option>
            {meta.users.filter((u) => u.role !== 'auditor').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Risk">
          <select value={f.risk} onChange={set('risk')}>{['high', 'medium', 'low'].map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select>
        </Field>
        <Field label="Reconciliation frequency">
          <select value={f.frequency} onChange={set('frequency')}>{['monthly', 'quarterly', 'annual'].map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select>
        </Field>
        <Field label="Materiality" hint="Variances at or above this need an explanation"><input type="number" min="0" value={f.materiality} onChange={set('materiality')} /></Field>
        <Field label="Tolerance" hint="Max unexplained difference to certify"><input type="number" min="0" step="0.01" value={f.tolerance} onChange={set('tolerance')} /></Field>
        <Field label="Options" className="span-2">
          <div className="row gap">
            <label className="check"><input type="checkbox" checked={!!f.recon_required} onChange={(e) => setF({ ...f, recon_required: e.target.checked })} /> Reconciliation required</label>
            <label className="check"><input type="checkbox" checked={!!f.is_bank} onChange={(e) => setF({ ...f, is_bank: e.target.checked })} /> Bank / cash account (enables matching)</label>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

// ---------------- close template ----------------
function Template() {
  const { data, error, reload } = useApi('/close/templates');
  const [edit, setEdit] = useState(null);
  const [run] = useAction();
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const tpl = data[0];
  if (!tpl) return <Empty title="No close template" />;
  const name = (id) => tpl.tasks.find((t) => t.id === id)?.name || '?';
  return (
    <Card flush title={tpl.name} subtitle="Recurring tasks roll forward each period with owners, due dates and dependencies intact"
      actions={<Button icon="plus" size="sm" onClick={() => setEdit({})}>Add task</Button>}>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Day</th><th>Task</th><th>Category</th><th>Scope</th><th>Owner</th><th>Depends on</th><th /></tr></thead>
          <tbody>
            {tpl.tasks.map((t) => (
              <tr key={t.id}>
                <td className="mono">{wdLabel(t.wd_offset)}</td>
                <td><strong>{t.name}</strong></td>
                <td>{t.category}</td>
                <td>{t.scope === 'group' ? <Tag tone="info">Group (once)</Tag> : <Tag tone="neutral">Each entity</Tag>}</td>
                <td>{t.owner_name || <span className="muted">Entity default</span>}</td>
                <td className="small">{t.depends_on.map(name).join(', ') || '—'}</td>
                <td className="r nowrap">
                  <Button size="sm" variant="ghost" onClick={() => setEdit(t)}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => window.confirm(`Remove "${t.name}" from the template? Existing period tasks are not affected.`) && run(async () => { await api.del(`/close/template-tasks/${t.id}`); reload(); }, 'Template task removed')}>Remove</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small pad">Changes apply to periods opened from now on. Open a new period from the Close page.</p>
      {edit && <TemplateTaskModal tpl={tpl} task={edit} onClose={() => setEdit(null)} onSaved={reload} />}
    </Card>
  );
}

function TemplateTaskModal({ tpl, task, onClose, onSaved }) {
  const { meta } = useApp();
  const [run, busy] = useAction();
  const isNew = !task.id;
  const [f, setF] = useState({
    name: task.name || '', category: task.category || 'General', scope: task.scope || 'entity',
    owner_id: task.owner_id || '', wd_offset: task.wd_offset ?? 1, depends_on: (task.depends_on || []).map(String),
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const body = { ...f, owner_id: Number(f.owner_id) || null, wd_offset: Number(f.wd_offset), depends_on: f.depends_on.map(Number) };
    const ok = await run(() => (isNew ? api.post(`/close/templates/${tpl.id}/tasks`, body) : api.put(`/close/template-tasks/${task.id}`, body)), 'Template saved');
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Modal open width={620} title={isNew ? 'Add template task' : `Edit "${task.name}"`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!f.name.trim()} onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Task name" className="span-2"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Category"><input value={f.category} onChange={set('category')} /></Field>
        <Field label="Workday" hint="e.g. -2 = two business days before period end; 3 = third business day after">
          <input type="number" value={f.wd_offset} onChange={set('wd_offset')} />
        </Field>
        <Field label="Scope">
          <select value={f.scope} onChange={set('scope')}>
            <option value="entity">Each entity</option>
            <option value="group">Group (once, on parent)</option>
          </select>
        </Field>
        <Field label="Owner" hint="Blank = each entity's default owner">
          <select value={f.owner_id} onChange={set('owner_id')}>
            <option value="">Entity default</option>
            {meta.users.filter((u) => u.role !== 'auditor').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Depends on" className="span-2" hint="Hold Ctrl/Cmd to select several">
          <select multiple size={7} value={f.depends_on} onChange={(e) => setF({ ...f, depends_on: [...e.target.selectedOptions].map((o) => o.value) })}>
            {tpl.tasks.filter((t) => t.id !== task.id).map((t) => <option key={t.id} value={t.id}>{wdLabel(t.wd_offset)} · {t.name}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}
