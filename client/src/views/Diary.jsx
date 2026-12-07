import { useEffect, useState } from 'react';
import { api, dayLabel, isoDate, periodOf, useMoney } from '../lib.js';
import { Equation } from './Dashboard.jsx';

export default function Diary({ tick, onAdd }) {
  const { fmt, short } = useMoney();
  const [day, setDay] = useState(() => new Date());
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api(`/summary?period=${periodOf(day)}`), api(`/expenses?date=${isoDate(day)}`)])
      .then(([summary, expenses]) => alive && setData({ summary, expenses }))
      .catch(console.error);
    return () => { alive = false; };
  }, [day, tick]);

  const shift = (n) => setDay((d) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; });

  async function remove(id) {
    if (confirm('Delete this expense?')) await api(`/expenses/${id}`, { method: 'DELETE' });
  }

  if (!data) return null;
  const { summary: s, expenses } = data;
  const total = expenses.reduce((sum, e) => sum + e.amount, 0);

  return (
    <>
      <div className="date-nav">
        <button className="icon-btn" aria-label="Previous day" onClick={() => shift(-1)}>‹</button>
        <span>{dayLabel(day)}</span>
        <button className="icon-btn" aria-label="Next day" onClick={() => shift(1)}>›</button>
      </div>

      <div className="card remaining-strip">
        <small>Monthly budget remaining</small>
        <Equation compact budget={short(s.budget)} spent={short(s.spent)} remaining={short(s.remaining)} over={s.remaining < 0} />
      </div>

      {s.categories.map((c) => {
        const items = expenses.filter((e) => e.category_id === c.id);
        const sum = items.reduce((t, e) => t + e.amount, 0);
        return (
          <div className="card" key={c.id}>
            <div className="section-head"><span>{c.icon} {c.name}</span><span>{sum ? fmt(sum) : ''}</span></div>
            <ul className="entries">
              {items.map((e) => (
                <li key={e.id}>
                  <span className="note">
                    {e.note || <span className="muted">Expense</span>}
                    {e.source !== 'manual' && <span className="auto-badge" title={`Added from a ${e.source} alert`}>🏦 auto</span>}
                  </span>
                  <span className="amt">{fmt(e.amount)}
                    <button className="del" aria-label="Delete" onClick={() => remove(e.id)}>×</button>
                  </span>
                </li>
              ))}
            </ul>
            <button className="add-link" onClick={() => onAdd(c.id, isoDate(day))}>ADD EXPENSE</button>
          </div>
        );
      })}

      <div className="card diary-total"><span>Total for the day</span><b>{fmt(total)}</b></div>
    </>
  );
}
