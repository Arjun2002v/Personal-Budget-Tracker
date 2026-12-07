import { useEffect, useState } from 'react';
import Ring from '../components/Ring.jsx';
import Sheet from '../components/Sheet.jsx';
import { api, isoDate, monthLabel, useMoney } from '../lib.js';

const ICONS = ['🎯', '🏠', '🚗', '✈️', '💻', '📱', '🎓', '💍', '🏖️', '🛡️', '🎮', '🚲'];
const COLORS = ['#0066ee', '#12a150', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];

export default function Goals({ tick }) {
  const { fmt } = useMoney();
  const [goals, setGoals] = useState(null);
  const [openId, setOpenId] = useState(null);       // goal detail being viewed
  const [editing, setEditing] = useState(null);     // {} for new goal, goal object to edit
  const [contribute, setContribute] = useState(null); // { goal, type }

  useEffect(() => { api('/goals').then(setGoals).catch(console.error); }, [tick]);
  if (!goals) return null;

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

  return (
    <>
      <div className="card goals-summary">
        <div>
          <small className="muted">Total saved</small>
          <div className="big-number">{fmt(totalSaved)}</div>
          <small className="muted">
            {goals.length ? `across ${goals.length} goal${goals.length > 1 ? 's' : ''} · ${fmt(totalTarget)} target` : 'No goals yet'}
          </small>
        </div>
        <button className="btn small" onClick={() => setEditing({})}>+ New goal</button>
      </div>

      {goals.length === 0 && (
        <div className="empty">🎯<br />Set a goal for something you want to buy<br />and track how much you've saved.</div>
      )}

      {goals.map((g) => (
        <div className={`card goal-card ${g.achieved ? 'done' : ''}`} key={g.id} onClick={() => setOpenId(g.id)}>
          <Ring pct={g.percent} size={78} color={g.achieved ? 'var(--green)' : g.color}>
            <strong className="ring-sm">{g.achieved ? '✓' : `${Math.floor(g.percent)}%`}</strong>
          </Ring>
          <div className="goal-main">
            <div className="goal-title">{g.icon} {g.name}</div>
            <div className="goal-amounts"><b>{fmt(g.saved)}</b> <span className="muted">of {fmt(g.target)}</span></div>
            <div className="goal-plan">{planText(g, fmt)}</div>
          </div>
          <button className="add-money" aria-label={`Add money to ${g.name}`}
            onClick={(e) => { e.stopPropagation(); setContribute({ goal: g, type: 'deposit' }); }}>+</button>
        </div>
      ))}
      {sheets}
    </>
  );
}

function planText(g, fmt) {
  if (g.achieved) return '🎉 Goal reached!';
  if (g.perMonth !== null) {
    return `Save ${fmt(g.perMonth)}/mo to reach it by ${monthLabel(g.targetDate)}`;
  }
  return `${fmt(g.remaining)} to go`;
}

function GoalDetail({ id, tick, onBack, onEdit, onContribute }) {
  const { fmt } = useMoney();
  const [g, setG] = useState(null);
  useEffect(() => { api(`/goals/${id}`).then(setG).catch(console.error); }, [id, tick]);
  if (!g) return null;

  // Is this month's saving on track with the plan?
  let pace = null;
  if (!g.achieved && g.neededThisMonth !== null) {
    const needed = g.neededThisMonth;
    pace = g.savedThisMonth >= needed
      ? { ok: true, text: `On track — you saved ${fmt(g.savedThisMonth)} this month.` }
      : { ok: false, text: `Save ${fmt(needed - g.savedThisMonth)} more this month to stay on track.` };
  }

  async function removeGoal() {
    if (confirm(`Delete "${g.name}" and its history?`)) {
      await api(`/goals/${g.id}`, { method: 'DELETE' });
      onBack();
    }
  }
  async function removeEntry(cid) {
    if (confirm('Delete this entry?')) await api(`/contributions/${cid}`, { method: 'DELETE' });
  }

  return (
    <>
      <div className="detail-nav">
        <button className="text-btn" onClick={onBack}>‹ Goals</button>
        <button className="text-btn" onClick={() => onEdit(g)}>Edit</button>
      </div>

      <div className="card goal-hero">
        <h2>{g.icon} {g.name}</h2>
        <Ring pct={g.percent} size={170} color={g.achieved ? 'var(--green)' : g.color}>
          <strong>{fmt(g.saved, 0)}</strong>
          <span>{g.achieved ? 'Goal reached 🎉' : `saved · ${g.percent}%`}</span>
        </Ring>
        <div className="equation">
          <div><b>{fmt(g.target, 0)}</b><small>Goal</small></div><span>−</span>
          <div><b>{fmt(g.saved, 0)}</b><small>Saved</small></div><span>=</span>
          <div><b className="accent">{fmt(g.remaining, 0)}</b><small>To go</small></div>
        </div>
        <ul className="goal-facts">
          <li><span>Target date</span><b>{g.targetDate ? monthLabel(g.targetDate) : 'None'}</b></li>
          {g.perMonth !== null && <li><span>Needed per month</span><b>{fmt(g.perMonth)}</b></li>}
          {g.monthsLeft !== null && <li><span>Months left</span><b>{g.monthsLeft}</b></li>}
          <li><span>Saved this month</span><b>{fmt(g.savedThisMonth)}</b></li>
        </ul>
        {pace && <p className={`pace ${pace.ok ? 'ok' : 'behind'}`}>{pace.text}</p>}
        <div className="btn-row">
          <button className="btn" onClick={() => onContribute(g, 'deposit')}>+ Add money</button>
          <button className="btn ghost" disabled={g.saved <= 0} onClick={() => onContribute(g, 'withdraw')}>Withdraw</button>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>History</h3></div>
        {g.contributions.length === 0 && <p className="muted small-text">No money added yet.</p>}
        <ul className="entries">
          {g.contributions.map((c) => (
            <li key={c.id}>
              <span>
                <span className="note">{c.note || (c.amount > 0 ? 'Deposit' : 'Withdrawal')}</span>
                <small className="muted block">{new Date(`${c.contributed_on}T00:00:00`).toLocaleDateString()}</small>
              </span>
              <span className={`amt ${c.amount > 0 ? 'pos' : 'neg'}`}>
                {c.amount > 0 ? '+' : ''}{fmt(c.amount)}
                <button className="del" aria-label="Delete" onClick={() => removeEntry(c.id)}>×</button>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <button className="text-btn danger" onClick={removeGoal}>Delete goal</button>
    </>
  );
}

function GoalSheet({ goal, onClose }) {
  const { cur } = useMoney();
  const isNew = !goal.id;
  const [icon, setIcon] = useState(goal.icon || '🎯');
  const [color, setColor] = useState(goal.color || COLORS[0]);
  const [error, setError] = useState('');

  async function save(form) {
    const body = {
      name: form.get('name'), icon, color,
      target_amount: form.get('target_amount'),
      target_date: form.get('target_date') || null,
    };
    try {
      await api(isNew ? '/goals' : `/goals/${goal.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onClose();
    } catch (err) { setError(err.message); }
  }

  return (
    <Sheet title={isNew ? 'New Goal' : 'Edit Goal'} onClose={onClose} onSubmit={save}>
      <div className="amount-input">
        <span>{cur}</span>
        <input name="target_amount" type="number" min="0.01" step="0.01" placeholder="0.00" inputMode="decimal"
               required defaultValue={goal.target ?? ''} autoFocus={isNew} />
      </div>
      <label className="row"><span>Saving for</span>
        <input name="name" placeholder="e.g. New laptop" required maxLength={60} defaultValue={goal.name ?? ''} />
      </label>
      <label className="row"><span>Target date <small className="muted">(optional)</small></span>
        <input name="target_date" type="date" min={isoDate(new Date())} defaultValue={goal.targetDate ?? ''} />
      </label>
      <div className="chips wrap">
        {ICONS.map((i) => (
          <button type="button" key={i} className={`chip icon ${i === icon ? 'active' : ''}`} onClick={() => setIcon(i)}>{i}</button>
        ))}
      </div>
      <div className="swatches">
        {COLORS.map((c) => (
          <button type="button" key={c} aria-label={c} className={c === color ? 'active' : ''}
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
  const [amount, setAmount] = useState('');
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
        <input autoFocus type="number" min="0.01" step="0.01" placeholder="0.00" inputMode="decimal" required
               value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <label className="row"><span>Note</span><input name="note" placeholder="e.g. Paycheck" maxLength={200} /></label>
      <label className="row"><span>Date</span><input name="contributed_on" type="date" required defaultValue={isoDate(new Date())} /></label>
      <p className={`sheet-hint ${error || after < 0 ? 'over' : ''}`}>
        {error || (after < 0
          ? `You only have ${fmt(goal.saved)} saved.`
          : `${fmt(after)} of ${fmt(goal.target)} after this (${Math.min(100, Math.round((after / goal.target) * 100))}%).`)}
      </p>
    </Sheet>
  );
}
