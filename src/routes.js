const express = require('express');
const { pool } = require('./db');
const { getSummary, currentPeriod, isValidPeriod } = require('./budget');

const router = express.Router();

const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
const toAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const bad = (res, msg) => res.status(400).json({ error: msg });
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ---- Summary -------------------------------------------------------------
router.get('/summary', wrap(async (req, res) => {
  const period = req.query.period || currentPeriod();
  if (!isValidPeriod(period)) return bad(res, 'period must be YYYY-MM');
  res.json(await getSummary(period));
}));

// ---- Spending per day (calendar dots + trends chart) ----------------------
router.get('/daily', wrap(async (req, res) => {
  const period = req.query.period || currentPeriod();
  if (!isValidPeriod(period)) return bad(res, 'period must be YYYY-MM');
  const { rows } = await pool.query(
    `SELECT to_char(d, 'YYYY-MM-DD') AS date, COALESCE(SUM(e.amount), 0) AS total, COUNT(e.id)::int AS count
       FROM generate_series($1::date, ($1::date + INTERVAL '1 month' - INTERVAL '1 day'), INTERVAL '1 day') AS d
       LEFT JOIN expenses e ON e.spent_on = d::date
      GROUP BY d ORDER BY d`, [`${period}-01`]);
  res.json(rows.map((r) => ({ date: r.date, total: Number(r.total), count: r.count })));
}));

// ---- Expenses ------------------------------------------------------------
router.get('/expenses', wrap(async (req, res) => {
  const { date, period } = req.query;
  let rows;
  if (date) {
    if (!isDate(date)) return bad(res, 'date must be YYYY-MM-DD');
    ({ rows } = await pool.query(
      `SELECT e.*, to_char(e.spent_on, 'YYYY-MM-DD') AS spent_on
         FROM expenses e WHERE e.spent_on = $1 ORDER BY e.created_at`, [date]));
  } else {
    const p = period || currentPeriod();
    if (!isValidPeriod(p)) return bad(res, 'period must be YYYY-MM');
    ({ rows } = await pool.query(
      `SELECT e.*, to_char(e.spent_on, 'YYYY-MM-DD') AS spent_on
         FROM expenses e
        WHERE e.spent_on >= $1::date AND e.spent_on < ($1::date + INTERVAL '1 month')
        ORDER BY e.spent_on DESC, e.created_at DESC`, [`${p}-01`]));
  }
  res.json(rows.map((r) => ({ ...r, amount: Number(r.amount) })));
}));

router.post('/expenses', wrap(async (req, res) => {
  const { category_id, note = '', spent_on } = req.body;
  const amount = toAmount(req.body.amount);
  if (!(amount > 0)) return bad(res, 'amount must be greater than 0');
  if (!Number.isInteger(Number(category_id))) return bad(res, 'category_id is required');
  if (spent_on !== undefined && !isDate(spent_on)) return bad(res, 'spent_on must be YYYY-MM-DD');

  const { rows: [cat] } = await pool.query('SELECT id FROM categories WHERE id = $1', [category_id]);
  if (!cat) return bad(res, 'category not found');

  // The INSERT fires the expenses_notify trigger -> pg_notify -> server -> Socket.io
  const { rows: [row] } = await pool.query(
    `INSERT INTO expenses (category_id, amount, note, spent_on)
     VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE))
     RETURNING *, to_char(spent_on, 'YYYY-MM-DD') AS spent_on`,
    [category_id, amount, String(note).slice(0, 200), spent_on || null]);
  res.status(201).json({ ...row, amount: Number(row.amount) });
}));

router.delete('/expenses/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM expenses WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
}));

// ---- Categories ----------------------------------------------------------
router.get('/categories', wrap(async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM categories ORDER BY sort_order, id');
  res.json(rows.map((c) => ({ ...c, monthly_limit: c.monthly_limit === null ? null : Number(c.monthly_limit) })));
}));

function parseLimit(v) {
  if (v === null || v === '' || v === undefined) return null;
  const n = toAmount(v);
  return n >= 0 ? n : NaN;
}

router.post('/categories', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return bad(res, 'name is required');
  const limit = parseLimit(req.body.monthly_limit);
  if (Number.isNaN(limit)) return bad(res, 'monthly_limit must be a positive number or empty');
  const { rows: [row] } = await pool.query(
    `INSERT INTO categories (name, icon, color, monthly_limit, sort_order)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories))
     RETURNING *`,
    [name.slice(0, 40), req.body.icon || '💸', req.body.color || '#0066ee', limit]);
  res.status(201).json(row);
}));

router.put('/categories/:id', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return bad(res, 'name is required');
  const limit = parseLimit(req.body.monthly_limit);
  if (Number.isNaN(limit)) return bad(res, 'monthly_limit must be a positive number or empty');
  const { rows: [row] } = await pool.query(
    `UPDATE categories SET name = $2, icon = COALESCE($3, icon), color = COALESCE($4, color), monthly_limit = $5
      WHERE id = $1 RETURNING *`,
    [req.params.id, name.slice(0, 40), req.body.icon || null, req.body.color || null, limit]);
  if (!row) return res.status(404).json({ error: 'not found' });
  res.json(row);
}));

router.delete('/categories/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM categories WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'not found' });
  await pool.query(`DELETE FROM alert_state WHERE scope_key = $1`, [`category:${req.params.id}`]);
  res.status(204).end();
}));

// ---- Settings ------------------------------------------------------------
router.get('/settings', wrap(async (_req, res) => {
  const { rows: [s] } = await pool.query('SELECT monthly_budget, currency FROM app_settings WHERE id = 1');
  res.json({ monthly_budget: Number(s.monthly_budget), currency: s.currency });
}));

router.put('/settings', wrap(async (req, res) => {
  const budget = toAmount(req.body.monthly_budget);
  if (!(budget >= 0)) return bad(res, 'monthly_budget must be 0 or more');
  const currency = String(req.body.currency || '$').slice(0, 4);
  const { rows: [s] } = await pool.query(
    `UPDATE app_settings SET monthly_budget = $1, currency = $2 WHERE id = 1
     RETURNING monthly_budget, currency`, [budget, currency]);
  res.json({ monthly_budget: Number(s.monthly_budget), currency: s.currency });
}));

// ---- Notifications -------------------------------------------------------
router.get('/notifications', wrap(async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50');
  const { rows: [{ count }] } = await pool.query('SELECT COUNT(*)::int AS count FROM notifications WHERE NOT is_read');
  res.json({ unread: count, items: rows });
}));

router.post('/notifications/read-all', wrap(async (req, res) => {
  await pool.query('UPDATE notifications SET is_read = true WHERE NOT is_read');
  req.app.get('io').emit('notifications:unread', 0);
  res.status(204).end();
}));

router.delete('/notifications', wrap(async (req, res) => {
  await pool.query('DELETE FROM notifications');
  req.app.get('io').emit('notifications:unread', 0);
  res.status(204).end();
}));

module.exports = router;
