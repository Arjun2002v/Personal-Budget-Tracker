import { createContext, useContext } from 'react';

export async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const periodOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export function dayLabel(d) {
  const diff = Math.round((new Date(isoDate(d)) - new Date(isoDate(new Date()))) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const monthLabel = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

// Currency formatting shared by every screen
export const CurrencyContext = createContext('$');

export function useMoney() {
  const cur = useContext(CurrencyContext);
  const fmt = (n, digits = 2) => {
    const v = Number(n) || 0;
    return `${v < 0 ? '-' : ''}${cur}${Math.abs(v).toLocaleString(undefined, {
      minimumFractionDigits: digits, maximumFractionDigits: digits,
    })}`;
  };
  return { cur, fmt, short: (n) => fmt(n, 0) };
}
