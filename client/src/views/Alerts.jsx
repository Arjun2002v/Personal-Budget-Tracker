import { useEffect, useState } from 'react';
import PageHead from '../components/PageHead.jsx';
import { api } from '../lib.js';

// Each alert carries a text label, not just a colour
const KIND = {
  over: { label: 'Over budget', cls: 'red' },
  warning: { label: 'Heads up', cls: 'amber' },
  goal: { label: 'Goal', cls: 'green' },
  reminder: { label: 'Reminder', cls: 'dark' },
};

export default function Alerts({ tick, unread }) {
  const [items, setItems] = useState([]);
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));

  useEffect(() => { api('/notifications').then((r) => setItems(r.items)).catch(console.error); }, [tick, unread]);

  async function enablePush() {
    if (perm !== 'granted') setPerm(await Notification.requestPermission());
  }

  return (
    <>
      <PageHead title="Alerts" />
      <div className="alerts-actions">
        {perm !== 'unsupported' ? (
          <button className="btn ghost small" onClick={enablePush}>
            {perm === 'granted' ? '✓ Phone alerts on' : '🔔 Turn on phone alerts'}
          </button>
        ) : <span />}
        <button className="text-btn" onClick={() => api('/notifications/read-all', { method: 'POST' })}>Mark all read</button>
      </div>
      {items.length === 0 && <div className="empty-state">🎉 No alerts — you're within budget.</div>}
      <ul className="alert-list">
        {items.map((n) => (
          <li key={n.id} className={n.is_read ? '' : 'unread'}>
            <div className="alert-top">
              <h4>{n.title}</h4>
              <span className={`pill ${KIND[n.level]?.cls ?? 'grey'}`}>{KIND[n.level]?.label ?? n.level}</span>
            </div>
            <p>{n.message}</p>
            <time>{new Date(n.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
          </li>
        ))}
      </ul>
    </>
  );
}
