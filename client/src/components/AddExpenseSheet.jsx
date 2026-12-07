import { useState } from 'react';
import Sheet from './Sheet.jsx';
import { api, isoDate, useMoney } from '../lib.js';

export default function AddExpenseSheet({ summary, initial, onClose }) {
  const { cur, fmt } = useMoney();
  const cats = summary.categories;
  const [catId, setCatId] = useState(initial.categoryId ?? cats[0]?.id);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(initial.date || isoDate(new Date()));
  const [error, setError] = useState('');

  // Live preview: warn before saving if this expense breaks a budget
  const amt = Number(amount) || 0;
  const cat = cats.find((c) => c.id === catId);
  let hint = '';
  let hintClass = '';
  if (cat && date.startsWith(summary.period)) {
    if (cat.limit !== null && cat.spent + amt > cat.limit) {
      hint = `⚠️ This puts ${cat.name} ${fmt(cat.spent + amt - cat.limit)} over its limit.`;
      hintClass = 'over';
    } else if (summary.spent + amt > summary.budget) {
      hint = `⚠️ This puts you ${fmt(summary.spent + amt - summary.budget)} over your monthly budget.`;
      hintClass = 'over';
    } else if (cat.limit !== null) {
      hint = `${fmt(cat.limit - cat.spent - amt)} left in ${cat.name} after this.`;
    } else {
      hint = `${fmt(summary.budget - summary.spent - amt)} left this month after this.`;
    }
  }

  async function save(form) {
    try {
      await api('/expenses', {
        method: 'POST',
        body: { category_id: catId, amount, note: String(form.get('note') || '').trim(), spent_on: date },
      });
      onClose(); // the dashboard updates itself via Socket.io
    } catch (err) { setError(err.message); }
  }

  return (
    <Sheet title="Add Expense" onClose={onClose} onSubmit={save}>
      <div className="amount-input">
        <span>{cur}</span>
        <input autoFocus type="number" min="0.01" step="0.01" placeholder="0.00" inputMode="decimal" required
               value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="chips">
        {cats.map((c) => (
          <button type="button" key={c.id} className={`chip ${c.id === catId ? 'active' : ''}`} onClick={() => setCatId(c.id)}>
            {c.icon} {c.name}
          </button>
        ))}
      </div>
      <label className="row"><span>Note</span><input name="note" placeholder="e.g. Coffee" maxLength={200} /></label>
      <label className="row"><span>Date</span><input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <p className={`sheet-hint ${error ? 'over' : hintClass}`}>{error || hint}</p>
    </Sheet>
  );
}
