import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { Icon } from './icons.jsx';
import { Avatar, Toasts } from './ui.jsx';

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/close', label: 'Close', icon: 'close' },
  { to: '/recons', label: 'Reconciliations', icon: 'recon' },
  { to: '/matching', label: 'Bank matching', icon: 'match' },
  { to: '/journals', label: 'Journals', icon: 'journal' },
  { to: '/audit', label: 'Audit trail', icon: 'audit' },
];

export default function Layout() {
  const { user, meta, period, periodId, setPeriodId, entityId, setEntityId, logout, can, toasts, dismissToast } = useApp();
  const navigate = useNavigate();
  if (!meta) return null;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="check" size={18} />
          </span>
          <span>Concillia</span>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <Icon name={n.icon} />
              {n.label}
            </NavLink>
          ))}
          {can('configure') && (
            <NavLink to="/admin" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <Icon name="admin" />
              Admin
            </NavLink>
          )}
        </nav>
        <div className="sidebar-foot">
          {user.role === 'auditor' && (
            <div className="auditor-note">
              <Icon name="shield" size={14} /> Read-only auditor access
            </div>
          )}
          <div className="muted-inv small">Close on schedule. Prove every balance.</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="row gap">
            <label className="top-select">
              <span>Period</span>
              <select value={periodId || ''} onChange={(e) => setPeriodId(e.target.value)}>
                {meta.periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} {p.status === 'locked' ? '· locked' : '· open'}
                  </option>
                ))}
              </select>
            </label>
            {period && (
              <span className={`period-status ${period.status}`}>
                <Icon name={period.status === 'locked' ? 'lock' : 'unlock'} size={14} />
                {period.status === 'locked' ? 'Locked' : 'Open'}
              </span>
            )}
            <label className="top-select">
              <span>Entity</span>
              <select value={entityId} onChange={(e) => setEntityId(e.target.value)}>
                {(!user.entityIds || user.entityIds.length > 1) && <option value="">All entities ({meta.entities.length})</option>}
                {meta.entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.code} · {e.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="row gap">
            <div className="user-chip">
              <Avatar name={user.name} />
              <div>
                <div className="user-name">{user.name}</div>
                <div className="muted small">{meta.roleLabels[user.role]}</div>
              </div>
            </div>
            <button
              className="icon-btn"
              title="Sign out"
              aria-label="Sign out"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              <Icon name="logout" />
            </button>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
      <Toasts toasts={toasts} dismiss={dismissToast} />
    </div>
  );
}
