import { useEffect, useState } from 'react';
import { api, useMoney } from '../lib.js';

const STATUS = {
  imported: { label: 'Added', cls: 'ok' },
  duplicate: { label: 'Duplicate', cls: 'muted' },
  ignored: { label: 'Skipped', cls: 'muted' },
  failed: { label: 'Failed', cls: 'bad' },
};

/** Settings section: forward bank debit alerts from your phone and they're tracked automatically. */
export default function AutoImport({ tick, categories }) {
  const { fmt } = useMoney();
  const [data, setData] = useState(null);
  const [rules, setRules] = useState([]);
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState('');
  const [sample, setSample] = useState('');
  const [result, setResult] = useState(null);

  const load = () => {
    api('/import/settings').then(setData).catch(console.error);
    api('/rules').then(setRules).catch(console.error);
  };
  useEffect(load, [tick]);

  if (!data) return null;
  const url = `${window.location.origin}/api/import/sms`;

  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copy this:', text); }
    setCopied(what);
    setTimeout(() => setCopied(''), 1500);
  }

  async function newToken() {
    if (!confirm('Make a new token? Your phone automation will stop working until you paste the new one.')) return;
    const { token } = await api('/import/token', { method: 'POST' });
    setData({ ...data, token });
    setShowToken(true);
  }

  async function check() {
    setResult({ preview: await api('/import/preview', { method: 'POST', body: { text: sample } }) });
  }
  async function addIt() {
    const r = await api('/import/test', { method: 'POST', body: { text: sample } });
    setResult({ imported: r });
    if (r.status === 'imported') setSample('');
    load();
  }

  async function addRule(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/rules', { method: 'POST', body: { keyword: f.get('keyword'), category_id: f.get('category_id') } });
      e.currentTarget.reset();
      load();
    } catch (err) { alert(err.message); }
  }
  async function removeRule(id) {
    await api(`/rules/${id}`, { method: 'DELETE' });
    load();
  }

  const p = result?.preview;

  return (
    <>
      <div className="card">
        <div className="card-head"><h3>🏦 Auto-track bank debits</h3></div>
        <p className="help">
          Forward your bank's debit alerts (SMS or email) to this app and each one is added as an
          expense automatically, with the category picked from the merchant. Credits, OTPs and reminders are ignored,
          and the same alert is never counted twice.
        </p>

        <label className="field-label">Webhook URL</label>
        <div className="copy-row">
          <code>{url}</code>
          <button type="button" className="text-btn" onClick={() => copy(url, 'url')}>{copied === 'url' ? 'Copied ✓' : 'Copy'}</button>
        </div>
        <label className="field-label">Import token <small className="muted">(keep this secret)</small></label>
        <div className="copy-row">
          <code>{showToken ? data.token : '•'.repeat(24)}</code>
          <button type="button" className="text-btn" onClick={() => setShowToken(!showToken)}>{showToken ? 'Hide' : 'Show'}</button>
          <button type="button" className="text-btn" onClick={() => copy(data.token, 'token')}>{copied === 'token' ? 'Copied ✓' : 'Copy'}</button>
        </div>
        <button type="button" className="text-btn small-link" onClick={newToken}>Make a new token</button>

        <details className="howto">
          <summary>📱 Android: forward bank SMS</summary>
          <ol>
            <li>Install an SMS-forwarding app that can send to a webhook (for example “SMS Forwarder”).</li>
            <li>Add a rule: sender is your bank (or message contains “debited” / “spent”).</li>
            <li>Action: <b>Webhook / HTTP POST</b> to the URL above with JSON body
              <code className="block-code">{'{"text": "%message%"}'}</code>
              (use the app's placeholder for the message text) and header <code>X-Import-Token: your token</code>.
              If the app can't set headers, add <code>?token=YOUR_TOKEN</code> to the end of the URL.</li>
          </ol>
        </details>
        <details className="howto">
          <summary>🍎 iPhone: Shortcuts automation</summary>
          <ol>
            <li>Open <b>Shortcuts → Automation → New → Message</b>. Choose your bank as sender (or “Message contains: debited”), set it to <b>Run immediately</b>.</li>
            <li>Add the action <b>Get Contents of URL</b>: URL above, Method <b>POST</b>, Header <code>X-Import-Token</code> = your token,
              Request Body <b>JSON</b> with key <code>text</code> = <i>Shortcut Input → Content</i>.</li>
          </ol>
        </details>
        <details className="howto">
          <summary>✉️ Email alerts</summary>
          <p>Use any automation (Gmail filter + Zapier/Make/IFTTT, or Google Apps Script) to POST the email body to
            <code>{url.replace('/sms', '/email')}</code> with the same token.</p>
        </details>
      </div>

      <div className="card">
        <div className="card-head"><h3>Test with a message</h3></div>
        <textarea className="sample" rows={3} value={sample} onChange={(e) => { setSample(e.target.value); setResult(null); }}
          placeholder="Paste a bank alert, e.g. “Rs.450.00 debited from A/c XX1234 to VPA swiggy@icici…”" />
        <div className="btn-row">
          <button type="button" className="btn ghost" disabled={!sample.trim()} onClick={check}>Check</button>
          <button type="button" className="btn" disabled={!sample.trim()} onClick={addIt}>Add as expense</button>
        </div>
        {p && (p.ok ? (
          <p className="pace ok">Reads as <b>{fmt(p.amount)}</b>{p.merchant && <> at <b>{p.merchant}</b></>} → {p.category?.icon} {p.category?.name}
            {p.matchedRule ? ` (rule “${p.matchedRule}”)` : ' (no rule matched)'}</p>
        ) : <p className="pace behind">Would be skipped: {p.reason}</p>)}
        {result?.imported && (
          <p className={`pace ${result.imported.status === 'imported' ? 'ok' : 'behind'}`}>
            {result.imported.status === 'imported' ? '✓ Added to your diary.' : result.imported.reason}
          </p>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h3>Category rules</h3><small className="muted">merchant contains → category</small></div>
        <form className="add-cat" onSubmit={addRule}>
          <input name="keyword" placeholder="e.g. starbucks" required minLength={2} maxLength={40} />
          <select name="category_id" required>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
          <button className="btn small" type="submit">Add</button>
        </form>
        <div className="rule-chips">
          {rules.map((r) => (
            <span key={r.id} className="rule-chip" title={r.category}>
              {r.icon} {r.keyword}
              <button type="button" aria-label={`Remove ${r.keyword}`} onClick={() => removeRule(r.id)}>×</button>
            </span>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>Recent alerts received</h3></div>
        {data.recent.length === 0 && <p className="muted small-text">Nothing received yet.</p>}
        <ul className="entries">
          {data.recent.map((m) => (
            <li key={m.id} className="import-row">
              <div className="import-main">
                <div>
                  <span className={`status-chip ${STATUS[m.status].cls}`}>{STATUS[m.status].label}</span>
                  {m.status === 'imported'
                    ? <b> {fmt(m.amount)} {m.merchant && `· ${m.merchant}`} → {m.icon} {m.category}</b>
                    : <span className="muted"> {m.reason}</span>}
                </div>
                <small className="muted raw">{m.raw_text}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
