import { useEffect, useMemo, useState } from 'react';
import PageHead from '../components/PageHead.jsx';
import { api, dailyAllowance, dayStatus, isoDate, periodOf, shortDate, useMoney } from '../lib.js';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Calendar: month grid with a spending dot per day, and the selected day's expenses. */
export default function CalendarView({ tick, onAdd }) {
  const { fmt, short } = useMoney();
  const todayIso = isoDate(new Date());
  const [selected, setSelected] = useState(todayIso);
  const [month, setMonth] = useState(() => periodOf(new Date()));
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/summary?period=${month}`),
      api(`/daily?period=${month}`),
      api(`/expenses?date=${selected}`),
    ]).then(([summary, days, expenses]) => alive && setData({ summary, days, expenses }))
      .catch(console.error);
    return () => { alive = false; };
  }, [month, selected, tick]);

  // Monday-first grid with the trailing/leading days of neighbouring months
  const cells = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const out = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      out.push({ iso: isoDate(d), day: d.getDate(), inMonth: d.getMonth() === m - 1 });
      if (i === 34 && d.getMonth() !== m - 1) break; // 5 rows are enough
    }
    return out;
  }, [month]);

  const shiftMonth = (n) => {
    const [y, m] = month.split('-').map(Number);
    const next = periodOf(new Date(y, m - 1 + n, 1));
    setMonth(next);
    setSelected(next === periodOf(new Date()) ? todayIso : `${next}-01`);
  };

  if (!data) return <PageHead title="Calendar" onAdd={() => onAdd(null, selected)} />;
  const { summary: s, days, expenses } = data;
  const allowance = dailyAllowance(s.budget, s.period);
  const totals = Object.fromEntries(days.map((d) => [d.date, d.total]));
  const catById = Object.fromEntries(s.categories.map((c) => [c.id, c]));
  const dayTotal = expenses.reduce((t, e) => t + e.amount, 0);
  const monthName = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  async function remove(e) {
    if (confirm(`Delete "${e.note || 'expense'}" (${fmt(e.amount)})?`)) await api(`/expenses/${e.id}`, { method: 'DELETE' });
  }

  return (
    <>
      <PageHead title="Calendar" onAdd={() => onAdd(null, selected)} />

      <div className="card month-card">
        <div className="month-head">
          <h3>{monthName}</h3>
          <div className="month-nav">
            <button aria-label="Previous month" onClick={() => shiftMonth(-1)}>‹</button>
            <button onClick={() => { setMonth(periodOf(new Date())); setSelected(todayIso); }}>Today</button>
            <button aria-label="Next month" onClick={() => shiftMonth(1)}>›</button>
          </div>
        </div>
        <div className="weekdays">{WEEKDAYS.map((w, i) => <span key={i}>{w}</span>)}</div>
        <div className="days">
          {cells.map((c) => {
            const status = c.inMonth && c.iso <= todayIso ? dayStatus(totals[c.iso] || 0, allowance) : 'empty';
            return (
              <button key={c.iso} className={`day ${c.inMonth ? '' : 'other'} ${c.iso === todayIso ? 'today' : ''} ${c.iso === selected ? 'selected' : ''}`}
                aria-label={`${shortDate(c.iso)}${totals[c.iso] ? `, spent ${fmt(totals[c.iso])}` : ''}`}
                onClick={() => { if (!c.inMonth) setMonth(c.iso.slice(0, 7)); setSelected(c.iso); }}>
                <span className="num">{c.day}</span>
                <span className={`dot ${status}`} />
              </button>
            );
          })}
        </div>
        <div className="legend" style={{ justifyContent: 'center', marginTop: 12 }}>
          <span><i style={{ background: 'var(--green)' }} />Under</span>
          <span><i style={{ background: 'var(--amber)' }} />Close</span>
          <span><i style={{ background: 'var(--red)' }} />Over {short(allowance)}/day</span>
        </div>
      </div>

      <div className="section-title">
        <h2>{selected === todayIso ? 'Today' : shortDate(selected)}</h2>
        <span>{expenses.length} expense{expenses.length === 1 ? '' : 's'} · {fmt(dayTotal)}</span>
      </div>

      {expenses.length === 0 ? (
        <div className="empty-state">No spending on this day 🎉<br />
          <button className="btn small" onClick={() => onAdd(null, selected)}>Add expense</button></div>
      ) : (
        <div className="list">
          {expenses.map((e) => {
            const c = catById[e.category_id];
            return (
              <button key={e.id} className="row-card" onClick={() => remove(e)} title="Tap to delete">
                <div className="icon-circle" style={{ background: c ? `${c.color}22` : undefined }}>{c?.icon ?? '💸'}</div>
                <div className="row-main">
                  <div className="row-title">{e.note || 'Expense'}</div>
                  <div className="row-sub">
                    {c?.name}
                    {e.source !== 'manual' && <span className="auto-badge">🏦 auto</span>}
                  </div>
                </div>
                <span className="money-pill">{fmt(e.amount)}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
