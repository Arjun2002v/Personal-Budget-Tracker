import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Login from './Login.jsx';
import { api } from './lib.js';
import './styles.css';

// Shows the login screen when the server has a password set and you're not logged in
function Root() {
  const [auth, setAuth] = useState(null);
  const check = () => api('/auth').then(setAuth).catch(() => setAuth({ required: false, authed: true }));
  useEffect(() => { check(); }, []);

  if (!auth) return <div className="loading">Loading…</div>;
  if (auth.required && !auth.authed) return <Login onLogin={check} />;
  return <App passwordEnabled={auth.required} />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>
);

// Lets phones install the app to the home screen
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
