const express = require('express');
const { pool } = require('./db');
const { currentPeriod } = require('./budget');

const MILESTONES = [25, 50, 75, 100];

const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
const toAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const bad = (res, msg) => res.status(400).json({ error: msg });
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const GOAL_SELECT = `
  SELECT g.id, g.name, g.icon, g.color, g.target_amount,
         to_char(g.target_date, 'YYYY-MM-DD') AS target_date,
         g.achieved_at, g.created_at, g.milestone_notified,
         COALESCE(SUM(c.amount), 0) AS saved,
         COALESCE(SUM(c.amount) FILTER (
           WHERE c.contributed_on >= date_trunc('month', CURRENT_DATE)), 0) AS saved_this_month
    FROM goals g
    LEFT JOIN goal_contributions c ON c.goal_id = g.id`;

/** Adds progress numbers and a "how much per month" plan to a goal row. */
function shapeGoal(g) {
  const target = Number(g.target_amount);
  const saved = Number(g.saved);
  const remaining = Math.max(0, +(target - saved).toFixed(2));
  let monthsLeft = null;
  let perMonth = null;
  if (g.target_date && remaining > 0) {
    const now = new Date();
    const end = new Date(`${g.target_date}T00:00:00`);
    // Months left including the current one (at least 1)
    monthsLeft = Math.max(1, (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth()) + 1);
    perMonth = +(remaining / monthsLeft).toFixed(2);
  }
  // What the plan asked for this month, measured from where you stood when the month began
  let neededThisMonth = null;
  if (g.target_date && monthsLeft !== null) {
    const savedThisMonth = Number(g.saved_this_month);
    neededThisMonth = +(Math.max(0, target - (saved - savedThisMonth)) / monthsLeft).toFixed(2);
  }
  return {
    id: g.id, name: g.name, icon: g.icon, color: g.color,
    target, saved, remaining,
    savedThisMonth: Number(g.saved_this_month),
    percent: Math.min(100, Math.round((saved / target) * 1000) / 10),
    targetDate: g.target_date,
    monthsLeft, perMonth, neededThisMonth,
    achieved: saved >= target,
    achievedAt: g.achieved_at,
    createdAt: g.created_at,
  };
}

async function getGoals(db = pool) {
  const { rows } = await db.query(`${GOAL_SELECT} GROUP BY g.id ORDER BY g.achieved_at NULLS FIRST, g.created_at`);
  return rows.map(shapeGoal);
}

async function getGoal(id, db = pool) {
  const { rows: [row] } = await db.query(`${GOAL_SELECT} WHERE g.id = $1 GROUP BY g.id`, [id]);
  return row ? shapeGoal(row) : null;
}

/**
 * Sends a notification when a goal passes 25 / 50 / 75 / 100 %.
 * Locks the goal row so two checks can't announce the same milestone.
 */
async function checkGoal(goalId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [locked] } = await client.query(
      'SELECT milestone_notified FROM goals WHERE id = $1 FOR UPDATE', [goalId]);
    if (!locked) { await client.query('COMMIT'); return []; }

    const goal = await getGoal(goalId, client);
    const { rows: [{ currency }] } = await client.query('SELECT currency FROM app_settings WHERE id = 1');
    const reached = MILESTONES.filter((m) => goal.saved >= (goal.target * m) / 100).pop() || 0;
    const created = [];

    if (reached > locked.milestone_notified) {
      const money = (n) => `${currency}${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const done = reached === 100;
      const title = done
        ? `🎉 Goal reached: ${goal.icon} ${goal.name}`
        : `${goal.icon} ${goal.name} is ${reached}% funded`;
      const message = done
        ? `You saved ${money(goal.saved)} — your ${money(goal.target)} goal is complete!`
        : `${money(goal.saved)} saved of ${money(goal.target)}. ${money(goal.remaining)} to go.`;
      const { rows: [n] } = await client.query(
        `INSERT INTO notifications (level, scope, goal_id, period, title, message)
         VALUES ('goal', 'goal', $1, $2, $3, $4) RETURNING *`,
        [goalId, currentPeriod(), title, message]);
      created.push(n);
    }
    if (reached !== locked.milestone_notified) {
      // Moving down (a withdrawal) resets it, so reaching the milestone again re-notifies.
      await client.query(
        `UPDATE goals SET milestone_notified = $2::smallint,
                achieved_at = CASE WHEN $2::smallint = 100 THEN COALESCE(achieved_at, now()) ELSE NULL END
          WHERE id = $1`, [goalId, reached]);
    }
    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---- Routes ----------------------------------------------------------------
const router = express.Router();

function parseGoalBody(body) {
  const name = String(body.name || '').trim().slice(0, 60);
  const target = toAmount(body.target_amount);
  const date = body.target_date || null;
  if (!name) return { error: 'name is required' };
  if (!(target > 0)) return { error: 'target_amount must be greater than 0' };
  if (date && !isDate(date)) return { error: 'target_date must be YYYY-MM-DD' };
  return { name, target, date, icon: body.icon || null, color: body.color || null };
}

router.get('/goals', wrap(async (_req, res) => res.json(await getGoals())));

router.get('/goals/:id', wrap(async (req, res) => {
  const goal = await getGoal(req.params.id);
  if (!goal) return res.status(404).json({ error: 'not found' });
  const { rows } = await pool.query(
    `SELECT id, amount, note, to_char(contributed_on, 'YYYY-MM-DD') AS contributed_on, created_at
       FROM goal_contributions WHERE goal_id = $1
      ORDER BY contributed_on DESC, created_at DESC`, [req.params.id]);
  res.json({ ...goal, contributions: rows.map((r) => ({ ...r, amount: Number(r.amount) })) });
}));

router.post('/goals', wrap(async (req, res) => {
  const g = parseGoalBody(req.body);
  if (g.error) return bad(res, g.error);
  const { rows: [row] } = await pool.query(
    `INSERT INTO goals (name, icon, color, target_amount, target_date)
     VALUES ($1, COALESCE($2, '🎯'), COALESCE($3, '#0066ee'), $4, $5) RETURNING id`,
    [g.name, g.icon, g.color, g.target, g.date]);
  res.status(201).json(await getGoal(row.id));
}));

router.put('/goals/:id', wrap(async (req, res) => {
  const g = parseGoalBody(req.body);
  if (g.error) return bad(res, g.error);
  const { rowCount } = await pool.query(
    `UPDATE goals SET name = $2, icon = COALESCE($3, icon), color = COALESCE($4, color),
                      target_amount = $5, target_date = $6
      WHERE id = $1`, [req.params.id, g.name, g.icon, g.color, g.target, g.date]);
  if (!rowCount) return res.status(404).json({ error: 'not found' });
  res.json(await getGoal(req.params.id));
}));

router.delete('/goals/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM goals WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
}));

// type: "deposit" (default) or "withdraw"
router.post('/goals/:id/contributions', wrap(async (req, res) => {
  const amount = toAmount(req.body.amount);
  const { note = '', contributed_on } = req.body;
  if (!(amount > 0)) return bad(res, 'amount must be greater than 0');
  if (contributed_on && !isDate(contributed_on)) return bad(res, 'contributed_on must be YYYY-MM-DD');
  const goal = await getGoal(req.params.id);
  if (!goal) return res.status(404).json({ error: 'goal not found' });
  const withdraw = req.body.type === 'withdraw';
  if (withdraw && amount > goal.saved) return bad(res, `You only have ${goal.saved.toFixed(2)} saved in this goal`);

  const { rows: [row] } = await pool.query(
    `INSERT INTO goal_contributions (goal_id, amount, note, contributed_on)
     VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE))
     RETURNING id, amount, note, to_char(contributed_on, 'YYYY-MM-DD') AS contributed_on`,
    [req.params.id, withdraw ? -amount : amount, String(note).slice(0, 200), contributed_on || null]);
  res.status(201).json({ ...row, amount: Number(row.amount) });
}));

router.delete('/contributions/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM goal_contributions WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
}));

module.exports = { router, checkGoal, getGoals };
