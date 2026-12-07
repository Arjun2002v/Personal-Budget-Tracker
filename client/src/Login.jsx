import { useState } from 'react';
import { api } from './lib.js';

export default function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/login', { method: 'POST', body: { password } });
      onLogin();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-logo">💰</div>
        <h1>Budget</h1>
        <p className="muted">Enter your password to continue</p>
        <input type="password" autoFocus autoComplete="current-password" placeholder="Password"
               value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="login-error">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Checking…' : 'Log in'}</button>
      </form>
    </div>
  );
}
