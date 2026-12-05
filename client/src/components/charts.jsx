export function ProgressBar({ value, max, tone = 'primary', height = 8 }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="progress" style={{ height }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`progress-fill tone-${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Vertical bar chart. data: [{label, value}] */
export function BarChart({ data, height = 160, format = (v) => v, highlightLast = true }) {
  if (!data.length) return <div className="muted small">No history yet.</div>;
  const max = Math.max(...data.map((d) => d.value), 1);
  const w = 100 / data.length;
  return (
    <div className="barchart" style={{ height }}>
      {data.map((d, i) => {
        const h = Math.max(4, (d.value / max) * (height - 44));
        const last = highlightLast && i === data.length - 1;
        return (
          <div key={d.label} className="bar-col" style={{ width: `${w}%` }}>
            <span className="bar-value">{format(d.value)}</span>
            <div className={`bar ${last ? 'bar-last' : ''}`} style={{ height: h }} title={`${d.label}: ${format(d.value)}`} />
            <span className="bar-label">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 100% stacked horizontal bar with legend. segments: [{key, label, value}] — colour comes from .seg-{key} */
export function StackedBar({ segments, onSelect }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  return (
    <div>
      <div className="stacked">
        {segments.filter((s) => s.value > 0).map((s) => (
          <div key={s.key} className={`seg seg-${s.key}`} style={{ width: `${(s.value / total) * 100}%` }} title={`${s.label}: ${s.value}`} />
        ))}
      </div>
      <ul className="legend">
        {segments.map((s) => (
          <li key={s.key} className={onSelect ? 'clickable' : ''} onClick={() => onSelect?.(s.key)}>
            <span className={`dot seg-${s.key}`} />
            {s.label}
            <strong>{s.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small ring for a single percentage. */
export function Ring({ pct, size = 64, stroke = 7 }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="ring" role="img" aria-label={`${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="ring-track" fill="none" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        strokeWidth={stroke}
        className="ring-fill"
        fill="none"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text">
        {pct}%
      </text>
    </svg>
  );
}
