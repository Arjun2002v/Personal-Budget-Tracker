import { useEffect, useState } from 'react';
import { api } from '../lib.js';

export default function Alerts({ tick, unread }) {
  const [items, setItems] = useState([]);
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));

  useEffect(() => { api('/notifications').then((r) => setItems(r.items)).catch(console.error); }, [tick, unread]);

  async function enablePush() {
    if (perm !== 'granted') setPerm(await Notification.requestPermission());
  }

  return (
    <>
      <div className="alerts-actions">
        {perm !== 'unsupported' && (
          <button className="text-btn" onClick={enablePush}>
            {perm === 'granted' ? '✅ Device alerts on' : '🔔 Enable device alerts'}
          </button>
        )}
        <button className="text-btn" onClick={() => api('/notifications/read-all', { method: 'POST' })}>Mark all read</button>
      </div>
      {items.length === 0 && <div className="empty">🎉 No alerts — you're within budget.</div>}
      <ul className="alert-list">
        {items.map((n) => (
          <li key={n.id} className={`${n.level} ${n.is_read ? '' : 'unread'}`}>
            <h4>{n.title}</h4>
            <p>{n.message}</p>
            <time>{new Date(n.created_at).toLocaleString()}</time>
          </li>
        ))}
      </ul>
    </>
  );
}
