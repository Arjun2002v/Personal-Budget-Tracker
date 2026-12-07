import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, periodOf, CurrencyContext } from './lib.js';
import Dashboard from './views/Dashboard.jsx';
import Diary from './views/Diary.jsx';
import Goals from './views/Goals.jsx';
import Alerts from './views/Alerts.jsx';
import Settings from './views/Settings.jsx';
import AddExpenseSheet from './components/AddExpenseSheet.jsx';
import Toasts from './components/Toasts.jsx';

const TITLES = { dashboard: 'Dashboard', diary: 'Diary', goals: 'Goals', alerts: 'Alerts', settings: 'Budget' };
const TABS = [
  { id: 'dashboard', icon: '🏠', label: 'Dashboard' },
  { id: 'diary', icon: '📒', label: 'Diary' },
  { id: 'fab' },
  { id: 'goals', icon: '🎯', label: 'Goals' },
  { id: 'alerts', icon: '🔔', label: 'Alerts' },
];

export default function App({ passwordEnabled }) {
  const [view, setView] = useState('dashboard');
  const [summary, setSummary] = useState(null);   // this month's budget summary
  const [tick, setTick] = useState(0);            // bumps on every real-time change -> views refetch
  const [live, setLive] = useState(false);
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [sheet, setSheet] = useState(null);       // { categoryId, date } when adding an expense
  const currency = useRef('$');
  if (summary) currency.current = summary.currency;

  const loadSummary = useCallback(
    () => api(`/summary?period=${periodOf(new Date())}`).then(setSummary).catch(console.error), []);
  useEffect(() => { loadSummary(); }, [tick, loadSummary]);

  const toast = useCallback((t) => {
    const key = `${Date.now()}-${Math.random()}`;
    setToasts((ts) => [{ ...t, key }, ...ts].slice(0, 4));
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.key !== key)), 6000);
  }, []);

  // ---- Real-time: Socket.io -------------------------------------------------
  useEffect(() => {
    const socket = io();
    const bump = () => setTick((t) => t + 1);
    socket.on('connect', () => { setLive(true); bump(); });
    socket.on('disconnect', () => setLive(false));
    socket.on('budget:changed', bump);
    socket.on('goals:changed', bump);
    socket.on('notifications:unread', setUnread);
    socket.on('expense:imported', (e) => toast({
      level: 'ok',
      title: `🏦 Tracked automatically: ${e.category.icon} ${e.category.name}`,
      message: `${e.merchant || 'Bank payment'}: ${currency.current}${Number(e.amount).toFixed(2)} added to your diary.`,
    }));
    socket.on('notification', (n) => {
      toast(n);
      if (navigator.vibrate) navigator.vibrate(n.level === 'over' ? [120, 60, 120] : 80);
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification(n.title, { body: n.message, tag: `budget-${n.id}` });
      }
    });
    return () => socket.disconnect();
  }, [toast]);

  if (!summary) return <div className="loading">Loading…</div>;

  const props = { summary, tick, toast, setView, passwordEnabled };

  return (
    <CurrencyContext.Provider value={summary.currency}>
      <div className="app">
        <header className="topbar">
          <h1>{TITLES[view]}</h1>
          <div className="topbar-right">
            <span className={`live ${live ? 'on' : ''}`} title="Real-time connection"><i />Live</span>
            <button className="gear" aria-label="Budget settings" onClick={() => setView('settings')}>⚙️</button>
          </div>
        </header>

        <main key={view} className="view">
          {view === 'dashboard' && <Dashboard {...props} />}
          {view === 'diary' && <Diary {...props} onAdd={(categoryId, date) => setSheet({ categoryId, date })} />}
          {view === 'goals' && <Goals {...props} />}
          {view === 'alerts' && <Alerts {...props} unread={unread} />}
          {view === 'settings' && <Settings {...props} />}
        </main>

        <nav className="tabbar">
          {TABS.map((t) => t.id === 'fab' ? (
            <button key="fab" className="fab" aria-label="Add expense" onClick={() => setSheet({})}>+</button>
          ) : (
            <button key={t.id} className={view === t.id ? 'active' : ''} onClick={() => setView(t.id)}>
              <span className="bell">
                {t.icon}
                {t.id === 'alerts' && unread > 0 && <i className="badge">{unread > 99 ? '99+' : unread}</i>}
              </span>
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {sheet && (
        <AddExpenseSheet summary={summary} initial={sheet} onClose={() => setSheet(null)} />
      )}
      <Toasts toasts={toasts} onClick={(t) => {
        setToasts((ts) => ts.filter((x) => x.key !== t.key));
        if (t.id) setView(t.level === 'goal' ? 'goals' : 'alerts');
      }} />
    </CurrencyContext.Provider>
  );
}
