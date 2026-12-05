import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../app-context.jsx';
import { useAction } from '../hooks.js';
import { api } from '../api.js';
import { Button, Card, ErrorState, Field, Loading, PageHeader, Money } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { money } from '../format.js';

const blankLine = () => ({ account_id: '', debit: '', credit: '', memo: '' });
const num = (v) => {
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export default function JournalForm() {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const { meta, period, periodId, entityId, user } = useApp();
  const [run, busy] = useAction();
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(!editing);
  const [f, setF] = useState(() => ({
    entity_id: entityId || meta.entities.find((e) => !user.entityIds || user.entityIds.includes(e.id))?.id || '',
    period_id: periodId,
    type: 'accrual',
    description: '',
    je_date: period?.end_date || '',
    auto_reverse: false,
    lines: [blankLine(), blankLine()],
  }));

  useEffect(() => {
    if (!editing) return;
    api
      .get(`/journals/${id}`)
      .then((je) => {
        setF({
          entity_id: je.entity_id,
          period_id: je.period_id,
          type: je.type,
          description: je.description,
          je_date: je.je_date,
          auto_reverse: !!je.auto_reverse,
          lines: je.lines.map((l) => ({ account_id: l.account_id, debit: l.debit || '', credit: l.credit || '', memo: l.memo || '' })),
          number: je.number,
        });
        setLoaded(true);
      })
      .catch(setError);
  }, [editing, id]);

  if (error) return <ErrorState error={error} />;
  if (!loaded) return <Loading />;

  const accounts = meta.accounts.filter((a) => a.entity_id === Number(f.entity_id));
  const currency = meta.entities.find((e) => e.id === Number(f.entity_id))?.currency || 'USD';
  const debit = f.lines.reduce((s, l) => s + num(l.debit), 0);
  const credit = f.lines.reduce((s, l) => s + num(l.credit), 0);
  const diff = Math.round((debit - credit) * 100) / 100;
  const balanced = diff === 0 && debit > 0;
  const needsReview = f.type === 'adjusting' || debit >= meta.reviewThreshold;

  const setLine = (i, k, v) => {
    const lines = f.lines.map((l, j) => (j === i ? { ...l, [k]: v, ...(k === 'debit' && v ? { credit: '' } : {}), ...(k === 'credit' && v ? { debit: '' } : {}) } : l));
    setF({ ...f, lines });
  };

  const payload = () => ({
    ...f,
    lines: f.lines.filter((l) => l.account_id).map((l) => ({ account_id: Number(l.account_id), debit: num(l.debit), credit: num(l.credit), memo: l.memo })),
  });

  const save = async (submit) => {
    const je = await run(async () => {
      const saved = editing ? await api.put(`/journals/${id}`, payload()) : await api.post('/journals', payload());
      if (submit) await api.post(`/journals/${saved.id}/submit`);
      return saved;
    }, submit ? 'Journal submitted for approval' : 'Draft saved');
    if (je) navigate(`/journals/${je.id}`);
  };

  return (
    <div className="stack">
      <PageHeader
        back={<button className="back-link" onClick={() => navigate(-1)}><Icon name="back" size={14} /> Back</button>}
        title={editing ? `Edit ${f.number}` : 'New journal entry'}
        subtitle={`${period?.label} · entries are validated before approval and posted to the ledger once approved`}
        actions={
          <>
            <Button variant="secondary" busy={busy} disabled={!f.description.trim()} onClick={() => save(false)}>Save draft</Button>
            <Button icon="check" busy={busy} disabled={!balanced || !f.description.trim()} onClick={() => save(true)}>Save &amp; submit</Button>
          </>
        }
      />

      <Card title="Header">
        <div className="form-grid cols-4">
          <Field label="Entity">
            <select value={f.entity_id} disabled={editing} onChange={(e) => setF({ ...f, entity_id: e.target.value, lines: [blankLine(), blankLine()] })}>
              {meta.entities.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name} ({e.currency})</option>)}
            </select>
          </Field>
          <Field label="Date">
            <input type="date" value={f.je_date} min={period?.start_date} max={period?.end_date} onChange={(e) => setF({ ...f, je_date: e.target.value })} />
          </Field>
          <Field label="Type">
            <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              <option value="standard">Standard</option>
              <option value="accrual">Accrual</option>
              <option value="recurring">Recurring</option>
              <option value="adjusting">Adjusting</option>
              <option value="reversing">Reversing</option>
            </select>
          </Field>
          <Field label="Auto-reverse">
            <label className="check pad-y">
              <input type="checkbox" checked={f.auto_reverse} onChange={(e) => setF({ ...f, auto_reverse: e.target.checked })} /> Reverse on day 1 of next period
            </label>
          </Field>
          <Field label="Description" className="span-4">
            <input value={f.description} placeholder="e.g. Accrued utilities" onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card title="Lines" flush>
        <div className="table-wrap">
          <table className="table je-lines">
            <thead><tr><th style={{ width: '38%' }}>Account</th><th className="r">Debit</th><th className="r">Credit</th><th>Memo</th><th /></tr></thead>
            <tbody>
              {f.lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    <select value={l.account_id} onChange={(e) => setLine(i, 'account_id', e.target.value)}>
                      <option value="">Choose account…</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.number} · {a.name}</option>)}
                    </select>
                  </td>
                  <td><input className="r" inputMode="decimal" value={l.debit} onChange={(e) => setLine(i, 'debit', e.target.value)} /></td>
                  <td><input className="r" inputMode="decimal" value={l.credit} onChange={(e) => setLine(i, 'credit', e.target.value)} /></td>
                  <td><input value={l.memo} onChange={(e) => setLine(i, 'memo', e.target.value)} /></td>
                  <td className="r">
                    {f.lines.length > 2 && (
                      <button className="icon-btn sm" aria-label="Remove line" onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })}>
                        <Icon name="trash" size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td><Button size="sm" variant="ghost" icon="plus" onClick={() => setF({ ...f, lines: [...f.lines, blankLine()] })}>Add line</Button></td>
                <td className="r"><Money value={debit} currency={currency} /></td>
                <td className="r"><Money value={credit} currency={currency} /></td>
                <td colSpan={2}>
                  {balanced ? (
                    <span className="text-ok"><Icon name="check" size={14} /> Balanced</span>
                  ) : debit === 0 && credit === 0 ? (
                    <span className="muted">Enter amounts</span>
                  ) : (
                    <span className="text-bad"><Icon name="alert" size={14} /> Out of balance by {money(Math.abs(diff), currency)}</span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <div className="banner banner-info">
        <Icon name="shield" />
        <div>
          Approval routing: {needsReview ? (
            <><strong>Reviewer + approver</strong>, because the entry is {f.type === 'adjusting' ? 'an adjusting entry' : `${money(meta.reviewThreshold)} or more`}.</>
          ) : (
            <><strong>Approver only</strong>, for entries under {money(meta.reviewThreshold)}. Adjusting entries always need a reviewer.</>
          )}{' '}
          You will not be able to review or approve your own entry.
        </div>
      </div>
    </div>
  );
}
