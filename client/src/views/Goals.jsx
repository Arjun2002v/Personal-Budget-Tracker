import { useEffect, useState } from 'react';
import PageHead from '../components/PageHead.jsx';
import Ring from '../components/Ring.jsx';
import Sheet from '../components/Sheet.jsx';
import Icon from '../components/Icon.jsx';
import { Meter } from './Dashboard.jsx';
import { api, isoDate, longDate, useMoney } from '../lib.js';

const ICONS = ['🎯', '📱', '💻', '🏍️', '🚗', '🏖️', '✈️', '🏠', '💍', '🎓', '🛡️', '🎮', '📷', '🎁'];
const COLORS = ['#6c5ce7', '#2fb36a', '#f2a516', '#ec4899', '#3b82f6', '#06b6d4'];

const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return isoDate(d); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);

function planLine(g, fmt) {
  if (g.achieved) return `${fmt(g.target)} · completed 🎉`;
  if (g.plan === 'daily') return `${fmt(g.target)} · done by ${longDate(g.finishDate)}`;
  if (g.plan === 'date') return `${fmt(g.target)} · by ${longDate(g.targetDate)}${g.overdue ? ' (past due)' : ''}`;
  return `${fmt(g.target)} · no daily plan`;
}

export default function Goals({ tick, toast }) {
  const { fmt, short } = useMoney();
  const [goals, setGoals] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(null);       // {} = new goal
  const [contribute, setContribute] = useState(null); // { goal, type }

  useEffect(() => { api('/goals').then(setGoals).catch(console.error); }, [tick]);
  if (!goals) return <PageHead title="Goals" />;

  async function quickSave(g) {
    try {
      await api(`/goals/${g.id}/contributions`, { method: 'POST', body: { amount: g.leftToday, note: 'Daily saving' } });
    } catch (err) { toast({ level: 'over', title: 'Could not save', message: err.message }); }
  }

  const sheets = (
    <>
      {editing && <GoalSheet goal={editing} onClose={() => setEditing(null)} />}
      {contribute && <ContributeSheet {...contribute} onClose={() => setContribute(null)} />}
    </>
  );

  if (openId && goals.some((g) => g.id === openId)) {
    return (
      <>
        <GoalDetail id={openId} tick={tick} onBack={() => setOpenId(null)}
          onEdit={setEditing} onContribute={(goal, type) => setContribute({ goal, type })} />
        {sheets}
      </>
    );
  }

  const totalSaved = goals.reduce((s, g) => s + g.saved, 0);
  const totalTarget = goals.reduce((s, g) => s + g.target, 0);
  const active = goals.filter((g) => !g.achieved && g.dailyTarget > 0);
  const savedToday = goals.reduce((s, g) => s + g.savedToday, 0);
  const todayTarget = active.reduce((s, g) => s + g.dailyTarget, 0);

  return (
    <>
      <PageHead title="Goals" onAdd={() => setEditing({})} addLabel="New goal" />

      {goals.length > 0 && (
        <div className="card goals-summary">
          <div className="trend-top">
            <div>
              <h3>Total saved</h3>
              <div className="big-number">{short(totalSaved)}</div>
            </div>
            <span className="trend-pct ok">{totalTarget ? Math.round((totalSaved / totalTarget) * 100) : 0}%</span>
          </div>
          <div className="stat-sub">of {short(totalTarget)} across {goals.length} goal{goals.length > 1 ? 's' : ''}</div>
          <Meter pct={todayTarget ? (Math.min(savedToday, todayTarget) / todayTarget) * 100 : 0} kind="save"
            label={todayTarget ? `${short(Math.min(savedToday, todayTarget))} / ${short(todayTarget)} today` : ''} />
        </div>
      )}

      {goals.length === 0 && (
        <div className="empty-state">
          🎯<br />Pick something you want to buy and save a little <b>every day</b>.<br />
          <button className="btn small" onClick={() => setEditing({})}>Create a goal</button>
        </div>
      )}

      {goals.map((g) => (
        <div className="goal-card" key={g.id}>
          <div className="goal-top" onClick={() => setOpenId(g.id)}>
            <div className="icon-circle" style={{ background: `${g.color}22` }}>{g.icon}</div>
            <div className="row-main">
              <div className="row-title">{g.name}</div>
              <div className="row-sub">{planLine(g, short)}</div>
            </div>
            {g.streak > 0 && <span className="pill amber">🔥 {g.streak}</span>}
          </div>

          {!g.achieved && g.dailyTarget > 0 && (
            <div className="goal-daily">
              <div className="amount">
                <b>{short(g.dailyTarget)}</b><span>/day</span>
                <small>{g.todayDone ? `Saved ${short(g.savedToday)} today` : g.savedToday > 0
                  ? `${short(g.savedToday)} saved · ${short(g.leftToday)} to go today` : 'Not saved yet today'}</small>
              </div>
              <span className={`pill ${g.todayDone ? 'green' : 'grey'}`}>{g.todayDone ? '✓ Done today' : 'Today'}</span>
            </div>
          )}

          <div className="streak-strip" aria-label="Last 14 days: filled means you hit your daily saving">
            {g.history.map((h, i) => (
              <span key={h.date} className={`${h.hit ? 'hit' : ''} ${i === 13 ? 'today' : ''}`}
                title={`${h.date}: ${fmt(h.amount)}`}>{Number(h.date.slice(8))}</span>
            ))}
          </div>

          <Meter pct={g.percent} kind="save" label={`${Math.floor(g.percent)}%`} />
          <div className="stat-sub">{short(g.saved)} saved · {short(g.remaining)} to go</div>

          {g.achieved ? (
            <div className="goal-done-banner">🎉 Goal reached! Time to buy it.</div>
          ) : (
            <div className="goal-actions">
              {g.dailyTarget > 0 && !g.todayDone ? (
                <button className="btn" onClick={() => quickSave(g)}><Icon name="check" size={18} />Save {short(g.leftToday)}</button>
              ) : (
                <button className="btn ghost" onClick={() => setContribute({ goal: g, type: 'deposit' })}>+ Add money</button>
              )}
              {g.dailyTarget > 0 && !g.todayDone && (
                <button className="btn ghost small" aria-label="Other amount" onClick={() => setContribute({ goal: g, type: 'deposit' })}>Other</button>
              )}
            </div>
          )}
        </div>
      ))}
      {sheets}
    </>
  );
}

function GoalDetail({ id, tick, onBack, onEdit, onContribute }) {
  const { fmt, short } = useMoney();
  const [g, setG] = useState(null);
  useEffect(() => { api(`/goals/${id}`).then(setG).catch(console.error); }, [id, tick]);
  if (!g) return null;

  async function removeGoal() {
    if (confirm(`Delete "${g.name}" and its history?`)) { await api(`/goals/${g.id}`, { method: 'DELETE' }); onBack(); }
  }
  async function removeEntry(cid) {
    if (confirm('Delete this entry?')) await api(`/contributions/${cid}`, { method: 'DELETE' });
  }

  return (
    <>
      <div className="detail-nav">
        <button className="round-btn" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <button className="btn ghost small" onClick={() => onEdit(g)}>Edit goal</button>
      </div>

      <div className="card goal-hero">
        <h2>{g.icon} {g.name}</h2>
        <Ring pct={g.percent} size={170} color={g.achieved ? 'var(--green)' : g.color}>
          <strong>{short(g.saved)}</strong>
          <span>{g.achieved ? 'Goal reached 🎉' : `saved · ${Math.floor(g.percent)}%`}</span>
        </Ring>
        <ul className="facts">
          <li><span>Goal</span><b>{fmt(g.target)}</b></li>
          <li><span>Still to save</span><b>{fmt(g.remaining)}</b></li>
          {g.plan !== 'none' && !g.achieved && <li><span>Save each day</span><b>{fmt(g.plan === 'daily' ? g.dailyAmount : g.dailyTarget)}</b></li>}
          {!g.achieved && g.dailyTarget > 0 && <li><span>Saved today</span><b>{fmt(g.savedToday)} of {fmt(g.dailyTarget)}</b></li>}
          {g.finishDate && !g.achieved && <li><span>{g.plan === 'daily' ? 'You\'ll have it by' : 'Target date'}</span><b>{longDate(g.finishDate)}</b></li>}
          {g.daysLeft !== null && !g.achieved && <li><span>Days left</span><b>{g.daysLeft}</b></li>}
          <li><span>Streak</span><b>{g.streak > 0 ? `🔥 ${g.streak} day${g.streak > 1 ? 's' : ''}` : '—'}</b></li>
        </ul>
        <div className="btn-row" style={{ width: '100%' }}>
          <button className="btn" onClick={() => onContribute(g, 'deposit')}>+ Add money</button>
          <button className="btn ghost" disabled={g.saved <= 0} onClick={() => onContribute(g, 'withdraw')}>Withdraw</button>
        </div>
      </div>

      <div className="section-title"><h2>History</h2><span>{g.contributions.length} entries</span></div>
      {g.contributions.length === 0 ? <div className="empty-state">No money added yet.</div> : (
        <div className="list">
          {g.contributions.map((c) => (
            <div key={c.id} className="row-card">
              <div className="icon-circle">{c.amount > 0 ? '⬆️' : '⬇️'}</div>
              <div className="row-main">
                <div className="row-title">{c.note || (c.amount > 0 ? 'Saved' : 'Withdrawn')}</div>
                <div className="row-sub">{longDate(c.contributed_on)}</div>
              </div>
              <span className={`amt ${c.amount > 0 ? 'pos' : 'neg'}`}>{c.amount > 0 ? '+' : ''}{fmt(c.amount)}</span>
              <button className="del" aria-label="Delete entry" onClick={() => removeEntry(c.id)}>×</button>
            </div>
          ))}
        </div>
      )}
      <button className="text-btn danger" onClick={removeGoal}>Delete goal</button>
    </>
  );
}

function GoalSheet({ goal, onClose }) {
  const { cur, fmt } = useMoney();
  const isNew = !goal.id;
  const today = isoDate(new Date());
  const [icon, setIcon] = useState(goal.icon || '🎯');
  const [color, setColor] = useState(goal.color || COLORS[0]);
  const [target, setTarget] = useState(goal.target ?? '');
  const [plan, setPlan] = useState(goal.plan === 'date' ? 'date' : 'daily');
  const [daily, setDaily] = useState(goal.dailyAmount ?? '');
  const [date, setDate] = useState(goal.targetDate ?? addDays(today, 90));
  const [error, setError] = useState('');

  // Live preview of the plan
  const left = Math.max(0, (Number(target) || 0) - (goal.saved || 0));
  let preview = null;
  if (left > 0 && plan === 'daily' && Number(daily) > 0) {
    const n = Math.ceil(left / Number(daily));
    preview = <>Save <b>{fmt(Number(daily))}</b> a day and you'll have it in <b>{n} days</b> — by <b>{longDate(addDays(today, n - 1))}</b>.</>;
  } else if (left > 0 && plan === 'date' && date >= today) {
    const n = daysBetween(today, date) + 1;
    preview = <>Save <b>{fmt(Math.ceil(left / n))}</b> a day for <b>{n} days</b> to reach it by <b>{longDate(date)}</b>.</>;
  }

  async function save(form) {
    const body = {
      name: form.get('name'), icon, color, target_amount: target,
      daily_amount: plan === 'daily' ? daily : null,
      target_date: plan === 'date' ? date : null,
    };
    try {
      await api(isNew ? '/goals' : `/goals/${goal.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onClose();
    } catch (err) { setError(err.message); }
  }

  return (
    <Sheet title={isNew ? 'New goal' : 'Edit goal'} onClose={onClose} onSubmit={save}>
      <div className="amount-input">
        <span>{cur}</span>
        <input type="number" min="1" step="1" placeholder="0" inputMode="numeric" required
               value={target} onChange={(e) => setTarget(e.target.value)} autoFocus={isNew} />
      </div>
      <label className="row"><span>Saving for</span>
        <input name="name" placeholder="e.g. iPhone, Goa trip" required maxLength={60} defaultValue={goal.name ?? ''} />
      </label>

      <div className="segmented">
        <button type="button" className={plan === 'daily' ? 'active' : ''} onClick={() => setPlan('daily')}>Save daily</button>
        <button type="button" className={plan === 'date' ? 'active' : ''} onClick={() => setPlan('date')}>By a date</button>
      </div>
      {plan === 'daily' ? (
        <label className="row"><span>Amount per day</span>
          <input type="number" min="1" step="1" placeholder={`${cur}100`} inputMode="numeric" required
                 value={daily} onChange={(e) => setDaily(e.target.value)} />
        </label>
      ) : (
        <label className="row"><span>Reach it by</span>
          <input type="date" min={today} required value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      )}
      {preview && <div className="plan-preview">{preview}</div>}

      <div className="chips wrap">
        {ICONS.map((i) => (
          <button type="button" key={i} className={`chip icon ${i === icon ? 'active' : ''}`} onClick={() => setIcon(i)}>{i}</button>
        ))}
      </div>
      <div className="swatches">
        {COLORS.map((c) => (
          <button type="button" key={c} aria-label={`Colour ${c}`} className={c === color ? 'active' : ''}
                  style={{ background: c }} onClick={() => setColor(c)} />
        ))}
      </div>
      <p className="sheet-hint over">{error}</p>
    </Sheet>
  );
}

function ContributeSheet({ goal, type: initialType, onClose }) {
  const { cur, fmt } = useMoney();
  const [type, setType] = useState(initialType);
  const [amount, setAmount] = useState(initialType === 'deposit' && goal.leftToday > 0 ? String(goal.leftToday) : '');
  const [error, setError] = useState('');
  const amt = Number(amount) || 0;
  const after = type === 'deposit' ? goal.saved + amt : goal.saved - amt;

  async function save(form) {
    try {
      await api(`/goals/${goal.id}/contributions`, {
        method: 'POST',
        body: { type, amount, note: String(form.get('note') || '').trim(), contributed_on: form.get('contributed_on') },
      });
      onClose();
    } catch (err) { setError(err.message); }
  }

  return (
    <Sheet title={`${goal.icon} ${goal.name}`} onClose={onClose} onSubmit={save}>
      <div className="segmented">
        <button type="button" className={type === 'deposit' ? 'active' : ''} onClick={() => setType('deposit')}>Add money</button>
        <button type="button" className={type === 'withdraw' ? 'active' : ''} onClick={() => setType('withdraw')}>Withdraw</button>
      </div>
      <div className="amount-input">
        <span>{cur}</span>
        <input autoFocus type="number" min="1" step="0.01" placeholder="0" inputMode="decimal" required
               value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <label className="row"><span>Note</span><input name="note" placeholder="e.g. Daily saving" maxLength={200} /></label>
      <label className="row"><span>Date</span><input name="contributed_on" type="date" required defaultValue={isoDate(new Date())} /></label>
      <p className={`sheet-hint ${error || after < 0 ? 'over' : ''}`}>
        {error || (after < 0
          ? `You only have ${fmt(goal.saved)} saved.`
          : `${fmt(after)} of ${fmt(goal.target)} after this (${Math.min(100, Math.floor((after / goal.target) * 100))}%).`)}
      </p>
    </Sheet>
  );
}
