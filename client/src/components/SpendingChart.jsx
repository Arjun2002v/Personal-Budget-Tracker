import { useState } from 'react';
import { dayStatus, shortDate, useMoney, STATUS_LABEL } from '../lib.js';

/**
 * One thin bar per day of the month, coloured by the daily allowance:
 * green = under, amber = close (80%+), red = over. The dashed line marks the
 * allowance, so "over" is also readable by height, not colour alone.
 * Tap a bar for the exact amount.
 */
export default function SpendingChart({ days, allowance, today, selected, onSelect }) {
  const { fmt, short } = useMoney();
  const [tip, setTip] = useState(null);
  const max = Math.max(allowance * 1.6, ...days.map((d) => d.total)) || 1;
  const pct = (v) => Math.min(100, (v / max) * 100);
  const n = days.length;
  const labelDays = [1, 8, 15, 22, 29].filter((d) => d <= n);

  const show = (d, i) => {
    setTip({ d, left: ((i + 0.5) / n) * 100 });
    onSelect?.(d.date);
  };

  return (
    <div className="chart" onMouseLeave={() => setTip(null)}
      role="img" aria-label={`Daily spending this month. Daily budget ${fmt(allowance)}. ` +
        days.filter((d) => d.date <= today && d.total > 0).map((d) => `${shortDate(d.date)}: ${fmt(d.total)}`).join('; ')}>
      <div className="chart-bars">
        {days.map((d, i) => {
          const status = d.date > today ? 'future' : dayStatus(d.total, allowance);
          const h = status === 'future' || status === 'empty' ? 3 : pct(d.total);
          return (
            <button key={d.date} type="button" className={`chart-bar ${status} ${selected === d.date ? 'selected' : ''}`}
              aria-label={`${shortDate(d.date)}: ${fmt(d.total)}`}
              onMouseEnter={() => show(d, i)} onFocus={() => show(d, i)} onClick={() => show(d, i)}>
              <span style={{ height: `${h}%` }} />
            </button>
          );
        })}
        <div className="chart-line" style={{ bottom: `${pct(allowance)}%` }}><em>{short(allowance)}/day</em></div>
      </div>
      <div className="chart-axis">
        {labelDays.map((day) => <span key={day} style={{ left: `${((day - 0.5) / n) * 100}%` }}>{day}</span>)}
      </div>
      {tip && tip.d.date <= today && (
        <div className="chart-tip" style={{ left: `clamp(48px, ${tip.left}%, calc(100% - 48px))`, bottom: `calc(${pct(Math.max(tip.d.total, allowance))}% + 30px)` }}>
          {shortDate(tip.d.date)}
          <b>{fmt(tip.d.total)}</b>
          {tip.d.total > 0 && STATUS_LABEL[dayStatus(tip.d.total, allowance)]}
        </div>
      )}
    </div>
  );
}
