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
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export const monthLabel = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

// Currency formatting shared by every screen (Indian grouping: ₹1,00,000)
export const CurrencyContext = createContext('₹');
export const LiveContext = createContext(false);

export function formatMoney(cur, n, digits) {
  const v = Number(n) || 0;
  const d = digits ?? (Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2);
  return `${v < 0 ? '-' : ''}${cur}${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

export function useMoney() {
  const cur = useContext(CurrencyContext);
  const fmt = (n, digits) => formatMoney(cur, n, digits);
  return { cur, fmt, short: (n) => fmt(Math.round(Number(n) || 0), 0) };
}

// ---- Daily spending allowance -------------------------------------------------
export const daysInMonth = (period) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
/** Even split of the monthly budget across the days of the month */
export const dailyAllowance = (budget, period) => budget / daysInMonth(period);

/** under / near (80%+) / over the daily allowance; "empty" for no spending */
export function dayStatus(total, allowance) {
  if (!(total > 0)) return 'empty';
  if (allowance <= 0 || total > allowance) return 'over';
  if (total >= allowance * 0.8) return 'near';
  return 'under';
}
export const STATUS_LABEL = { under: 'Under daily budget', near: 'Close to daily budget', over: 'Over daily budget', empty: 'No spending' };

export const shortDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
export const longDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
