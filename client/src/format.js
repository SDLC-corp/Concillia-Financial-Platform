const moneyFmt = {};

export function money(n, currency = 'USD') {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  moneyFmt[currency] ||= new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencySign: 'accounting',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return moneyFmt[currency].format(Number(n));
}

export const amount = (n) =>
  n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const compact = (n) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function toDate(v) {
  if (!v) return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00Z`);
  if (/^\d{4}-\d{2}-\d{2} \d/.test(s)) return new Date(`${s.replace(' ', 'T')}Z`);
  return new Date(s);
}

const isDateOnly = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));

export const date = (v) =>
  v ? toDate(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: isDateOnly(v) ? 'UTC' : undefined }) : '—';

export const dateShort = (v) =>
  v ? toDate(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: isDateOnly(v) ? 'UTC' : undefined }) : '—';

export const dateTime = (v) =>
  v ? toDate(v).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';

export function relTime(v) {
  if (!v) return '';
  const diff = (Date.now() - toDate(v).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return dateShort(v);
}

export const wdLabel = (n) => `WD${n}`;

const LABELS = {
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
  prepared: 'Prepared',
  reviewed: 'Reviewed',
  certified: 'Certified',
  rejected: 'Sent back',
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  posted: 'Posted',
  open: 'Open',
  locked: 'Locked',
  auto: 'Auto-matched',
  review: 'Needs review',
  confirmed: 'Matched',
  exception: 'Exception',
  timing: 'Timing item',
  adjustment: 'Adjustment',
  pending: 'Pending',
  denied: 'Denied',
};
export const statusLabel = (s) => LABELS[s] || String(s || '').replace(/_/g, ' ');

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
