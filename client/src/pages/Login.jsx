import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { api } from '../api.js';
import { Button, Field } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';

const ROLE_HINTS = {
  admin: 'Configure users, accounts, templates',
  cfo: 'Dashboards, final sign-off, period lock',
  controller: 'Runs the close, reviews and approves',
  preparer: 'Prepares recs and journals',
  reviewer: 'Reviews recs and journals',
  approver: 'Approves and certifies',
  auditor: 'Read-only, scoped evidence access',
};

export default function Login() {
  const { user, login } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState([]);

  useEffect(() => {
    api.get('/auth/demo-users').then(setDemo).catch(() => setDemo([]));
  }, []);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e, creds) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(creds?.email ?? email, creds?.password ?? password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <div className="login">
      <div className="login-hero">
        <div className="brand brand-lg">
          <span className="brand-mark">
            <Icon name="check" size={22} />
          </span>
          Concillia
        </div>
        <h1>Close on schedule.<br />Prove every balance.</h1>
        <p>
          Close calendars, account reconciliation, transaction matching, journals and audit evidence in one place, so the
          close runs on a live system instead of spreadsheets and email.
        </p>
        <ul className="hero-points">
          <li><Icon name="close" size={16} /> Close checklists with dependencies, sign-offs and period lock</li>
          <li><Icon name="recon" size={16} /> Import, compare, prepare, certify for every balance sheet account</li>
          <li><Icon name="match" size={16} /> Rule-based matching: 1:1, 1:many, many:1 with tolerances</li>
          <li><Icon name="audit" size={16} /> Maker-checker journals and a tamper-evident audit trail</li>
        </ul>
      </div>
      <div className="login-panel">
        <form className="login-card" onSubmit={submit}>
          <h2>Sign in</h2>
          <Field label="Work email">
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <div className="form-error">{error}</div>}
          <Button type="submit" busy={busy} className="btn-block">Sign in</Button>
        </form>
        {demo.length > 0 && (
          <div className="demo-users">
            <div className="muted small">Demo accounts (password <code>demo1234</code>), click to sign in as:</div>
            <div className="demo-grid">
              {demo.map((u) => (
                <button key={u.email} className="demo-user" disabled={busy} onClick={() => submit(null, { email: u.email, password: 'demo1234' })}>
                  <strong>{u.name}</strong>
                  <span>{u.title}</span>
                  <span className="muted">{ROLE_HINTS[u.role]}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
