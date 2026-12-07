import { useEffect, useState } from 'react';
import { api } from '../lib.js';
import AutoImport from './AutoImport.jsx';
import PageHead from '../components/PageHead.jsx';
import Icon from '../components/Icon.jsx';

export default function Settings({ tick, toast, passwordEnabled, setView }) {
  const [settings, setSettings] = useState(null);
  const [cats, setCats] = useState([]);

  useEffect(() => { api('/settings').then(setSettings).catch(console.error); }, []);
  useEffect(() => { api('/categories').then(setCats).catch(console.error); }, [tick]);

  async function saveSettings(e) {
    e.preventDefault();
    try {
      await api('/settings', { method: 'PUT', body: settings });
      toast({ level: 'ok', title: '✅ Saved', message: 'Monthly budget updated.' });
    } catch (err) { alert(err.message); }
  }

  async function saveLimit(c, value) {
    try {
      await api(`/categories/${c.id}`, { method: 'PUT', body: { name: c.name, monthly_limit: value === '' ? null : value } });
    } catch (err) { alert(err.message); }
  }

  async function removeCat(c) {
    if (confirm(`Delete "${c.name}" and all of its expenses?`)) await api(`/categories/${c.id}`, { method: 'DELETE' });
  }

  async function addCat(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/categories', { method: 'POST', body: Object.fromEntries(f) });
      e.currentTarget.reset();
    } catch (err) { alert(err.message); }
  }

  return (
    <>
      <PageHead title="Settings">
        <button className="round-btn" aria-label="Back" onClick={() => setView('dashboard')}><Icon name="back" /></button>
      </PageHead>
      {settings && (
        <form className="card form" onSubmit={saveSettings}>
          <div className="card-head"><h3>Monthly budget</h3><small className="muted">Indian time (IST)</small></div>
          <label className="row"><span>Budget</span>
            <input type="number" min="0" step="0.01" inputMode="decimal" required value={settings.monthly_budget}
                   onChange={(e) => setSettings({ ...settings, monthly_budget: e.target.value })} />
          </label>
          <label className="row"><span>Currency symbol</span>
            <input maxLength={4} required value={settings.currency}
                   onChange={(e) => setSettings({ ...settings, currency: e.target.value })} />
          </label>
          <button className="btn" type="submit">Save</button>
        </form>
      )}

      <div className="card">
        <div className="card-head"><h3>Category limits</h3><small className="muted">blank = no limit</small></div>
        <ul className="limit-list">
          {cats.map((c) => (
            <li key={`${c.id}-${c.monthly_limit}`}>
              <span>{c.icon}</span>
              <span className="name">{c.name}</span>
              <input type="number" min="0" step="0.01" placeholder="No limit" inputMode="decimal"
                     defaultValue={c.monthly_limit ?? ''} onBlur={(e) => {
                       if (e.target.value !== String(c.monthly_limit ?? '')) saveLimit(c, e.target.value);
                     }} />
              <button className="del" aria-label="Delete category" onClick={() => removeCat(c)}>×</button>
            </li>
          ))}
        </ul>
        <form className="add-cat" onSubmit={addCat}>
          <input name="icon" className="emoji-input" defaultValue="💸" maxLength={4} aria-label="Icon" />
          <input name="name" placeholder="New category" required maxLength={40} />
          <input name="monthly_limit" type="number" min="0" step="0.01" placeholder="Limit" inputMode="decimal" />
          <button className="btn small" type="submit">Add</button>
        </form>
      </div>

      <AutoImport tick={tick} categories={cats} />

      {passwordEnabled && (
        <button className="text-btn danger" onClick={async () => {
          await api('/logout', { method: 'POST' });
          window.location.reload();
        }}>Log out</button>
      )}
    </>
  );
}
