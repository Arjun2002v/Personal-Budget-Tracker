import { useEffect, useState } from 'react';
import PageHead from '../components/PageHead.jsx';
import SpendingChart from '../components/SpendingChart.jsx';
import { api, dailyAllowance, isoDate, useMoney } from '../lib.js';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export function Meter({ pct, kind = 'spend', label }) {
  const p = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className="meter">
      <div className="track">
        <div className={`fill ${kind}`} style={{ width: `${p}%`, '--full': `${p ? (100 / p) * 100 : 100}%` }} />
      </div>
      <b>{label ?? `${Math.round(pct || 0)}%`}</b>
    </div>
  );
}

function Stat({ title, icon, value, pill, sub, meter }) {
  return (
    <div className="stat">
      <div className="stat-head"><span>{title}</span><span>{icon}</span></div>
      <div className="stat-value"><b>{value}</b>{pill}</div>
      <div className="stat-sub">{sub}</div>
      {meter}
    </div>
  );
}

export default function Dashboard({ summary: s, tick, setView, onAdd, onSettings }) {
  const { fmt, short } = useMoney();
  const [days, setDays] = useState([]);
  const [goals, setGoals] = useState([]);
  useEffect(() => {
    api(`/daily?period=${s.period}`).then(setDays).catch(console.error);
    api('/goals').then(setGoals).catch(console.error);
  }, [tick, s.period]);

  const now = new Date();
  const today = isoDate(now);
  const allowance = dailyAllowance(s.budget, s.period);
  const usedPct = s.budget > 0 ? (s.spent / s.budget) * 100 : 0;
  const daysLeft = days.length ? days.length - now.getDate() + 1 : 1;

  // Today: what's left of the budget, split over the remaining days
  const spentToday = days.find((d) => d.date === today)?.total ?? 0;
  const todayAllowance = Math.max(0, (s.remaining + spentToday) / daysLeft);
  const todayPct = todayAllowance > 0 ? (spentToday / todayAllowance) * 100 : spentToday > 0 ? 100 : 0;
  const overDays = days.filter((d) => d.date <= today && d.total > allowance).length;

  // Goals: today's saving across all active goals
  const active = goals.filter((g) => !g.achieved && g.dailyTarget > 0);
  const goalTarget = active.reduce((t, g) => t + g.dailyTarget, 0);
  const goalSaved = active.reduce((t, g) => t + Math.min(g.savedToday, g.dailyTarget), 0);
  const bestStreak = Math.max(0, ...goals.map((g) => g.streak));

  const top = [...s.categories].sort((a, b) => b.spent - a.spent)[0];

  return (
    <>
      <PageHead eyebrow={`${greeting()} 👋`} title="Overview" onSettings={onSettings} onAdd={() => onAdd()} />

      <div className="card">
        <div className="trend-top">
          <div>
            <h3>Spent in {now.toLocaleDateString('en-IN', { month: 'long' })}</h3>
            <div className="big-number">{short(s.spent)}</div>
          </div>
          <span className={`trend-pct ${s.remaining < 0 ? 'bad' : 'ok'}`}>{Math.round(usedPct)}%</span>
        </div>
        <div className="legend">
          <span><i style={{ background: 'var(--green)' }} />Under</span>
          <span><i style={{ background: 'var(--amber)' }} />Close</span>
          <span><i style={{ background: 'var(--red)' }} />Over {short(allowance)}/day</span>
        </div>
        {days.length > 0 && <SpendingChart days={days} allowance={allowance} today={today} />}
        <p className="chart-note">
          {overDays === 0 ? 'No days over your daily budget so far 🎉'
            : `${overDays} day${overDays > 1 ? 's' : ''} over your daily budget this month`}
        </p>
      </div>

      <div className="stat-grid">
        <Stat title="Left to spend" icon="💰" value={short(Math.abs(s.remaining))}
          pill={<span className={`pill ${s.remaining < 0 ? 'red' : 'green'}`}>{s.remaining < 0 ? 'Over' : `${Math.max(0, Math.round(100 - usedPct))}% left`}</span>}
          sub={s.remaining < 0 ? `over ${short(s.budget)} budget` : `${short(s.remaining / daysLeft)}/day · ${daysLeft} days`}
          meter={<Meter pct={usedPct} kind={s.remaining < 0 ? 'over' : 'spend'} />} />
        <Stat title="Spent today" icon="🧾" value={short(spentToday)}
          pill={<span className={`pill ${todayPct > 100 ? 'red' : todayPct >= 80 ? 'amber' : 'green'}`}>
            {todayPct > 100 ? `+${Math.round(todayPct - 100)}%` : `${Math.round(100 - todayPct)}% left`}</span>}
          sub={`of ${short(todayAllowance)} for today`}
          meter={<Meter pct={todayPct} kind={todayPct > 100 ? 'over' : 'spend'} />} />
        <Stat title="Saved today" icon="🎯" value={short(goalSaved)}
          pill={active.length > 0 && <span className={`pill ${goalSaved >= goalTarget ? 'green' : 'grey'}`}>{goalSaved >= goalTarget ? 'Done' : `${short(goalTarget - goalSaved)} left`}</span>}
          sub={active.length ? `of ${short(goalTarget)} daily goals` : 'No daily goals yet'}
          meter={<Meter pct={goalTarget ? (goalSaved / goalTarget) * 100 : 0} kind="save" />} />
        <Stat title="Top category" icon={top?.icon ?? '📊'} value={short(top?.spent ?? 0)}
          pill={top?.limit != null && <span className={`pill ${top.level === 2 ? 'red' : top.level === 1 ? 'amber' : 'green'}`}>{top.level === 2 ? 'Over' : `${Math.round((top.spent / top.limit) * 100)}%`}</span>}
          sub={top ? `${top.name}${top.limit != null ? ` · of ${short(top.limit)}` : ''}` : '—'}
          meter={<Meter pct={top?.limit ? (top.spent / top.limit) * 100 : 0} kind={top?.level === 2 ? 'over' : 'spend'} />} />
      </div>

      <div className="section-title">
        <h2>Today's savings</h2>
        <span>{bestStreak > 1 ? `🔥 ${bestStreak}-day streak` : `${active.length} goal${active.length === 1 ? '' : 's'}`}</span>
      </div>
      {goals.length === 0 ? (
        <div className="empty-state">Saving up for something?<br />
          <button className="btn small" onClick={() => setView('goals')}>Set a daily saving goal</button></div>
      ) : (
        <div className="list">
          {goals.filter((g) => !g.achieved).slice(0, 3).map((g) => (
            <button key={g.id} className="row-card" onClick={() => setView('goals')}>
              <div className="icon-circle" style={{ background: `${g.color}22` }}>{g.icon}</div>
              <div className="row-main">
                <div className="row-title">{g.name}</div>
                <div className="row-sub">{g.todayDone ? `Saved ${short(g.savedToday)} today` : `Save ${short(g.leftToday)} today`} · {Math.floor(g.percent)}% there</div>
              </div>
              <span className={`money-pill ${g.todayDone ? 'done' : ''}`}>{g.todayDone ? '✓ Done' : short(g.leftToday)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="section-title"><h2>Categories</h2><span>This month</span></div>
      <div className="list">
        {s.categories.map((c) => {
          const pct = c.limit ? (c.spent / c.limit) * 100 : 0;
          return (
            <div key={c.id} className="row-card stack">
              <div className="icon-circle" style={{ background: `${c.color}22` }}>{c.icon}</div>
              <div className="row-main">
                <div className="row-title">{c.name}</div>
                <div className={`row-sub ${c.level === 2 ? 'bad' : ''}`}>
                  {c.limit === null ? 'No limit' : c.remaining < 0 ? `${fmt(-c.remaining)} over limit` : `${fmt(c.remaining)} left of ${short(c.limit)}`}
                </div>
              </div>
              <span className={`money-pill ${c.level === 2 ? 'over' : ''}`}>{fmt(c.spent)}</span>
              {c.limit !== null && <Meter pct={pct} kind={c.level === 2 ? 'over' : 'spend'} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
