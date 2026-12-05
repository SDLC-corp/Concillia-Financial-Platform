import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { money, statusLabel, cap, initials } from '../format.js';

export function Button({ variant = 'primary', size, busy, icon, children, className = '', ...rest }) {
  return (
    <button className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`} disabled={busy || rest.disabled} {...rest}>
      {busy ? <span className="spinner sm" /> : icon ? <Icon name={icon} size={16} /> : null}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Card({ title, subtitle, actions, children, className = '', flush }) {
  return (
    <section className={`card ${flush ? 'card-flush' : ''} ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions && <div className="row gap-sm">{actions}</div>}
        </header>
      )}
      <div className="card-body">{children}</div>
    </section>
  );
}

export const StatusPill = ({ status, children }) => <span className={`pill pill-${status}`}>{children || statusLabel(status)}</span>;

export const RiskBadge = ({ risk }) => <span className={`risk risk-${risk}`}>{cap(risk)}</span>;

export const Tag = ({ tone = 'neutral', icon, children, title }) => (
  <span className={`tag tag-${tone}`} title={title}>
    {icon && <Icon name={icon} size={12} />}
    {children}
  </span>
);

export function Money({ value, currency = 'USD', tone }) {
  const cls = tone === 'auto' ? (Math.abs(value) < 0.005 ? 'text-ok' : 'text-bad') : tone ? `text-${tone}` : '';
  return <span className={`num ${cls}`}>{money(value, currency)}</span>;
}

export function Avatar({ name, size = 28 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }} title={name}>
      {initials(name)}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }) {
  return (
    <div className="page-head">
      <div>
        {back}
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="row gap-sm wrap">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone, onClick }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, width = 560 }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && closeRef.current?.();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** A modal that asks for one line of text, e.g. a rejection reason. */
export function PromptModal({ open, title, label, placeholder, confirmLabel = 'Confirm', danger, minLength = 1, onConfirm, onClose }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  const submit = async () => {
    setBusy(true);
    const ok = await onConfirm(text.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} busy={busy} disabled={text.trim().length < minLength} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Field label={label}>
        <textarea rows={3} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
      </Field>
    </Modal>
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Empty({ icon = 'file', title, children }) {
  return (
    <div className="empty">
      <Icon name={icon} size={28} />
      <strong>{title}</strong>
      {children && <div className="muted small">{children}</div>}
    </div>
  );
}

export const Loading = ({ label = 'Loading…' }) => (
  <div className="loading">
    <span className="spinner" /> {label}
  </div>
);

export function ErrorState({ error, onRetry }) {
  return (
    <div className="error-state">
      <Icon name="alert" size={22} />
      <div>
        <strong>{error?.status === 403 ? 'You do not have access' : error?.status === 404 ? 'Not found' : 'Could not load this page'}</strong>
        <div className="muted small">{error?.message}</div>
      </div>
      {onRetry && error?.status !== 403 && error?.status !== 404 && (
        <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>
      )}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={`tab ${value === t.value ? 'active' : ''}`} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Horizontal workflow stepper. steps: [{label, sub, state: 'done'|'current'|'todo'|'skipped'}] */
export function Stepper({ steps }) {
  return (
    <ol className="stepper">
      {steps.map((s, i) => (
        <li key={s.label} className={`step step-${s.state}`}>
          <span className="step-dot">{s.state === 'done' ? <Icon name="check" size={14} /> : i + 1}</span>
          <span className="step-text">
            <span className="step-label">{s.label}</span>
            {s.sub && <span className="step-sub">{s.sub}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function FileButton({ accept, onFile, children, icon = 'upload', variant = 'secondary', busy, disabled }) {
  const ref = useRef(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
      <Button variant={variant} icon={icon} busy={busy} disabled={disabled} onClick={() => ref.current?.click()}>
        {children}
      </Button>
    </>
  );
}

export function Segmented({ options, value, onChange, disabled }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} disabled={disabled} className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toasts({ toasts, dismiss }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
          <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={16} />
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
