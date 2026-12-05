export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const badRequest = (m, d) => new HttpError(400, m, d);
export const forbidden = (m) => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const conflict = (m, d) => new HttpError(409, m, d);

export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const nowIso = () => new Date().toISOString();

// ---------- dates (all ISO yyyy-mm-dd, UTC) ----------
export const toIso = (d) => d.toISOString().slice(0, 10);
export const todayIso = () => toIso(new Date());
export function parseDate(s) {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !isNaN(parseDate(s));
export const addDays = (d, n) => {
  const r = new Date(d);
  r.setUTCDate(r.getUTCDate() + n);
  return r;
};
const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);

/**
 * Close workday dates relative to period end.
 * WD1 = first business day after period end, WD2 the next, ...
 * WD-1 = last business day on/before period end, WD-2 the one before, ...
 */
export function workdayDate(periodEnd, offset) {
  let d = parseDate(periodEnd);
  if (offset > 0) {
    let c = 0;
    while (c < offset) {
      d = addDays(d, 1);
      if (!isWeekend(d)) c++;
    }
    return toIso(d);
  }
  while (isWeekend(d)) d = addDays(d, -1);
  let c = -1;
  while (c > Math.min(offset, -1)) {
    d = addDays(d, -1);
    if (!isWeekend(d)) c--;
  }
  return toIso(d);
}

/** Business days after `startIso` up to and including `endIso`. */
export function businessDaysBetween(startIso, endIso) {
  let d = parseDate(startIso);
  const end = parseDate(endIso);
  let c = 0;
  while (d < end) {
    d = addDays(d, 1);
    if (!isWeekend(d)) c++;
  }
  return c;
}

export function monthBounds(year, month) {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));
  return { start_date: toIso(start), end_date: toIso(end) };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const periodLabel = (year, month) => `${MONTHS[month - 1]} ${year}`;

// ---------- CSV ----------
/** Minimal RFC-4180 CSV parser. Returns array of objects keyed by lower-cased, trimmed headers. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text).replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!nonEmpty.length) return [];
  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return nonEmpty.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export function parseAmount(v) {
  if (v === null || v === undefined || v === '') return NaN;
  let s = String(v).trim().replace(/[$€£,\s]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  const n = Number(s);
  return neg ? -n : n;
}

export function toCsv(rows, headers) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}
