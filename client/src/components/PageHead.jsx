import { useContext } from 'react';
import Icon from './Icon.jsx';
import { LiveContext } from '../lib.js';

/** Big page title with round action buttons on the right. */
export default function PageHead({ eyebrow, title, onSettings, onAdd, addLabel = 'Add expense', children }) {
  const live = useContext(LiveContext);
  return (
    <header className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
      </div>
      <div className="head-actions">
        {children}
        {onSettings && (
          <button className="round-btn" aria-label="Settings" onClick={onSettings}>
            <Icon name="settings" />
            <i className={`live-dot ${live ? 'on' : ''}`} title={live ? 'Live updates on' : 'Reconnecting…'} />
          </button>
        )}
        {onAdd && (
          <button className="round-btn dark" aria-label={addLabel} onClick={onAdd}><Icon name="plus" /></button>
        )}
      </div>
    </header>
  );
}
