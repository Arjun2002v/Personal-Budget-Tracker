import { useEffect } from 'react';

/** Bottom sheet with Cancel / title / Save header, like a native mobile modal. */
export default function Sheet({ title, onClose, onSubmit, saveLabel = 'Save', children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet" onSubmit={(e) => { e.preventDefault(); onSubmit(new FormData(e.currentTarget)); }}>
        <div className="sheet-head">
          <button type="button" className="text-btn" onClick={onClose}>Cancel</button>
          <h3>{title}</h3>
          <button type="submit" className="text-btn strong">{saveLabel}</button>
        </div>
        {children}
      </form>
    </div>
  );
}
