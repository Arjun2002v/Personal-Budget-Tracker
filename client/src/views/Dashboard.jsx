import { useEffect, useState } from 'react';
import Ring from '../components/Ring.jsx';
import { api, useMoney } from '../lib.js';

const levelColor = (l) => (l === 2 ? 'var(--red)' : l === 1 ? 'var(--amber)' : 'var(--blue)');

export default function Dashboard({ summary: s, tick, setView }) {
  const { fmt, short } = useMoney();
  const [goals, setGoals] = useState([]);
  useEffect(() => { api('/goals').then(setGoals).catch(console.error); }, [tick]);

  const over = s.remaining < 0;
  const now = new Date();
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const pct = s.budget > 0 ? (s.spent / s.budget) * 100 : s.spent > 0 ? 100 : 0;

  return (
    <>
      <div className="card hero">
        <div className="hero-head">
          <h2>Budget Remaining</h2>
          <span className="muted">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        </div>
        <div className="hero-body">
          <Ring pct={pct} color={levelColor(s.level)}>
            <strong style={{ color: over ? 'var(--red)' : undefined }}>{short(Math.abs(s.remaining))}</strong>
            <span>{over ? 'Over budget' : 'Remaining'}</span>
          </Ring>
          <ul className="hero-stats">
            <Stat icon="🏁" label="Budget" value={fmt(s.budget)} />
            <Stat icon="🧾" label="Spent" value={fmt(s.spent)} />
            <Stat icon="📅" label="Daily left" value={fmt(Math.max(0, s.remaining) / daysLeft)} />
          </ul>
        </div>
        <Equation budget={short(s.budget)} spent={short(s.spent)} remaining={short(s.remaining)} over={over} />
      </div>

      <div className="card">
        <div className="card-head"><h3>Categories</h3><small className="muted">this month</small></div>
        <ul className="cat-list">
          {s.categories.map((c) => <CategoryRow key={c.id} c={c} />)}
        </ul>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Savings goals</h3>
          <button className="text-btn" onClick={() => setView('goals')}>{goals.length ? 'See all' : 'Add a goal'}</button>
        </div>
        {goals.length === 0 && <p className="muted small-text">Saving up for something? Set a goal and track it here.</p>}
        <ul className="cat-list">
          {goals.slice(0, 3).map((g) => (
            <li key={g.id} onClick={() => setView('goals')} className="clickable">
              <div className="cat-row">
                <div className="cat-icon" style={{ background: `${g.color}1f` }}>{g.icon}</div>
                <div className="cat-main">
                  <div className="cat-top"><span>{g.name}</span><span>{g.percent}%</span></div>
                  <div className="cat-sub"><span>{fmt(g.saved)} saved</span><span>of {fmt(g.target)}</span></div>
                  <div className="bar"><i style={{ width: `${g.percent}%`, background: g.achieved ? 'var(--green)' : g.color }} /></div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Stat({ icon, label, value }) {
  return (
    <li><span className="stat-icon">{icon}</span><div><small>{label}</small><b>{value}</b></div></li>
  );
}

export function Equation({ budget, spent, remaining, over, compact }) {
  return (
    <div className={`equation ${compact ? 'compact' : ''}`}>
      <div><b>{budget}</b><small>Budget</small></div><span>−</span>
      <div><b>{spent}</b><small>Spent</small></div><span>=</span>
      <div><b className={`accent ${over ? 'over' : ''}`}>{remaining}</b><small>Remaining</small></div>
    </div>
  );
}

function CategoryRow({ c }) {
  const { fmt } = useMoney();
  const p = c.limit ? Math.min(100, (c.spent / c.limit) * 100) : 0;
  const left = c.limit === null ? 'No limit'
    : c.remaining < 0 ? `${fmt(-c.remaining)} over` : `${fmt(c.remaining)} left`;
  return (
    <li className={`lvl-${c.level}`}>
      <div className="cat-row">
        <div className="cat-icon" style={{ background: `${c.color}1f` }}>{c.icon}</div>
        <div className="cat-main">
          <div className="cat-top"><span>{c.name}</span><span>{fmt(c.spent)}</span></div>
          <div className="cat-sub"><span className="left">{left}</span><span>{c.limit !== null && `of ${fmt(c.limit)}`}</span></div>
          {c.limit !== null && <div className="bar"><i style={{ width: `${p}%` }} /></div>}
        </div>
      </div>
    </li>
  );
}
