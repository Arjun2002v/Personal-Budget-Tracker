// Turns a forwarded bank alert into an expense.
// Endpoints for the phone are protected by a secret import token (not the
// login cookie), because SMS-forwarding apps and iPhone Shortcuts can't log in.
const crypto = require('crypto');
const express = require('express');
const { pool } = require('./db');
const { parseDebitMessage } = require('./parser');

const SOURCES = ['sms', 'email', 'bank'];

async function pickCategory(merchant, text, db = pool) {
  const { rows: rules } = await db.query(
    `SELECT r.keyword, r.category_id FROM category_rules r
       JOIN categories c ON c.id = r.category_id
      ORDER BY length(r.keyword) DESC`);
  const haystacks = [merchant, text].filter(Boolean).map((s) => s.toLowerCase());
  for (const h of haystacks) {
    const hit = rules.find((r) => h.includes(r.keyword.toLowerCase()));
    if (hit) return { categoryId: hit.category_id, matched: hit.keyword };
  }
  const { rows: [fallback] } = await db.query(
    `SELECT id FROM categories ORDER BY (name = 'Other') DESC, sort_order DESC, id DESC LIMIT 1`);
  return { categoryId: fallback?.id ?? null, matched: null };
}

const localDate = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Parse + categorise without saving (used by the "Test a message" box). */
async function preview(text) {
  const parsed = parseDebitMessage(text);
  if (!parsed.ok) return parsed;
  const cat = await pickCategory(parsed.merchant, text);
  const { rows: [c] } = await pool.query('SELECT id, name, icon FROM categories WHERE id = $1', [cat.categoryId]);
  return { ...parsed, category: c || null, matchedRule: cat.matched };
}

/**
 * Records a debit alert as an expense (or explains why it was skipped).
 * The INSERT fires the expenses trigger, so budget alerts happen automatically.
 */
async function importMessage({ text, source = 'sms', receivedAt }) {
  const raw = String(text || '').slice(0, 2000);
  const parsed = parseDebitMessage(raw);
  const log = (status, reason, expenseId = null) => pool.query(
    `INSERT INTO imported_messages (source, raw_text, status, reason, expense_id) VALUES ($1, $2, $3, $4, $5)`,
    [source, raw, status, reason, expenseId]);

  if (!parsed.ok) {
    await log('ignored', parsed.reason);
    return { status: 'ignored', reason: parsed.reason };
  }

  const { categoryId } = await pickCategory(parsed.merchant, raw);
  if (!categoryId) {
    await log('failed', 'No categories exist');
    return { status: 'failed', reason: 'No categories exist' };
  }

  // Same alert forwarded twice must not count twice
  const externalId = parsed.ref
    ? `ref:${parsed.ref}`
    : `msg:${crypto.createHash('sha256').update(raw.replace(/\s+/g, ' ').trim().toLowerCase()).digest('hex')}`;
  const when = receivedAt && !isNaN(Date.parse(receivedAt)) ? new Date(receivedAt) : new Date();

  const { rows: [expense] } = await pool.query(
    `INSERT INTO expenses (category_id, amount, note, spent_on, source, merchant, external_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING
     RETURNING id, category_id, amount, note, merchant, source, to_char(spent_on, 'YYYY-MM-DD') AS spent_on`,
    [categoryId, parsed.amount, parsed.merchant || 'Card / bank payment', localDate(when), source, parsed.merchant, externalId]);

  if (!expense) {
    await log('duplicate', 'Already imported');
    return { status: 'duplicate', reason: 'Already imported' };
  }
  await log('imported', null, expense.id);
  const { rows: [cat] } = await pool.query('SELECT name, icon FROM categories WHERE id = $1', [categoryId]);
  return { status: 'imported', expense: { ...expense, amount: Number(expense.amount), category: cat } };
}

// ---- Routes ----------------------------------------------------------------
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

async function tokenMatches(given) {
  if (!given) return false;
  const { rows: [s] } = await pool.query('SELECT import_token FROM app_settings WHERE id = 1');
  const a = Buffer.from(String(given));
  const b = Buffer.from(s.import_token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function messageText(req) {
  if (typeof req.body === 'string') return req.body;
  const b = req.body || {};
  // Accept the field names that common SMS-forwarder apps and Shortcuts send
  return b.text ?? b.message ?? b.body ?? b.msg ?? b.content ?? b.sms ?? '';
}

function notify(req, result) {
  if (result.status === 'imported') req.app.get('io').emit('expense:imported', result.expense);
}

/** Public, token-protected: called by your phone. POST /api/import/sms or /api/import/email */
const publicRouter = express.Router();
publicRouter.post('/import/:source', express.text({ type: 'text/*' }), wrap(async (req, res, next) => {
  const source = req.params.source;
  if (!SOURCES.includes(source)) return next(); // e.g. /import/test -> logged-in routes
  const token = req.get('x-import-token') || req.query.token || req.body?.token;
  if (!(await tokenMatches(token))) return res.status(401).json({ error: 'Invalid import token' });

  const text = messageText(req);
  if (!String(text).trim()) return res.status(400).json({ error: 'Send the message text as "text"' });
  const result = await importMessage({ text, source, receivedAt: req.body?.received_at || req.body?.date });
  notify(req, result);
  res.status(result.status === 'imported' ? 201 : 200).json(result);
}));

/** Logged-in routes for the settings screen. */
const router = express.Router();

router.get('/import/settings', wrap(async (_req, res) => {
  const [{ rows: [s] }, { rows: recent }] = await Promise.all([
    pool.query('SELECT import_token FROM app_settings WHERE id = 1'),
    pool.query(`SELECT m.id, m.source, m.raw_text, m.status, m.reason, m.created_at,
                       e.amount, e.merchant, c.name AS category, c.icon
                  FROM imported_messages m
                  LEFT JOIN expenses e ON e.id = m.expense_id
                  LEFT JOIN categories c ON c.id = e.category_id
                 ORDER BY m.created_at DESC LIMIT 15`),
  ]);
  res.json({ token: s.import_token, recent: recent.map((r) => ({ ...r, amount: r.amount && Number(r.amount) })) });
}));

router.post('/import/token', wrap(async (_req, res) => {
  const token = crypto.randomBytes(16).toString('hex');
  await pool.query('UPDATE app_settings SET import_token = $1 WHERE id = 1', [token]);
  res.json({ token });
}));

router.post('/import/preview', wrap(async (req, res) => res.json(await preview(req.body?.text))));

router.post('/import/test', wrap(async (req, res) => {
  const result = await importMessage({ text: req.body?.text, source: 'sms' });
  notify(req, result);
  res.json(result);
}));

router.get('/rules', wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT r.id, r.keyword, r.category_id, c.name AS category, c.icon
       FROM category_rules r JOIN categories c ON c.id = r.category_id
      ORDER BY c.sort_order, lower(r.keyword)`);
  res.json(rows);
}));

router.post('/rules', wrap(async (req, res) => {
  const keyword = String(req.body?.keyword || '').trim().toLowerCase().slice(0, 40);
  const categoryId = Number(req.body?.category_id);
  if (keyword.length < 2) return res.status(400).json({ error: 'Keyword must be at least 2 characters' });
  const { rows: [row] } = await pool.query(
    `INSERT INTO category_rules (keyword, category_id) VALUES ($1, $2)
     ON CONFLICT (lower(keyword)) DO UPDATE SET category_id = EXCLUDED.category_id
     RETURNING *`, [keyword, categoryId]);
  res.status(201).json(row);
}));

router.delete('/rules/:id', wrap(async (req, res) => {
  await pool.query('DELETE FROM category_rules WHERE id = $1', [req.params.id]);
  res.status(204).end();
}));

module.exports = { router, publicRouter, importMessage, preview };
