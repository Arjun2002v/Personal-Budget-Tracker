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

const REMINDER_HOUR = Number(process.env.REMINDER_HOUR ?? 20); // 8 pm: nudge if today's saving isn't done
const HISTORY_DAYS = 120;

const GOAL_SELECT = `
  SELECT g.id, g.name, g.icon, g.color, g.target_amount, g.daily_amount,
         to_char(g.target_date, 'YYYY-MM-DD') AS target_date,
         g.achieved_at, g.created_at, g.milestone_notified,
         to_char(g.last_daily_done_on, 'YYYY-MM-DD') AS last_daily_done_on,
         to_char(g.last_reminder_on, 'YYYY-MM-DD') AS last_reminder_on,
         COALESCE(SUM(c.amount), 0) AS saved,
         COALESCE(SUM(c.amount) FILTER (WHERE c.contributed_on < CURRENT_DATE), 0) AS saved_before_today,
         COALESCE(SUM(c.amount) FILTER (WHERE c.contributed_on = CURRENT_DATE), 0) AS saved_today
    FROM goals g
    LEFT JOIN goal_contributions c ON c.goal_id = g.id`;

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return localDate(d); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);

/** Money saved per day for each goal over the last HISTORY_DAYS days: Map<goalId, Map<date, amount>> */
async function dailyTotals(goalIds, db) {
  const map = new Map(goalIds.map((id) => [Number(id), new Map()]));
  if (!goalIds.length) return map;
  const { rows } = await db.query(
    `SELECT goal_id, to_char(contributed_on, 'YYYY-MM-DD') AS day, SUM(amount) AS amount
       FROM goal_contributions
      WHERE goal_id = ANY($1::int[]) AND contributed_on > CURRENT_DATE - $2::int
      GROUP BY goal_id, contributed_on`, [goalIds.map(Number), HISTORY_DAYS]);
  for (const r of rows) map.get(r.goal_id)?.set(r.day, Number(r.amount));
  return map;
}

/**
 * Progress plus the daily saving plan.
 * plan "daily": you save a fixed amount every day -> we work out the finish date.
 * plan "date":  you pick a finish date -> we work out how much to save each day.
 */
function shapeGoal(g, days = new Map()) {
  const today = localDate(new Date());
  const target = Number(g.target_amount);
  const saved = Number(g.saved);
  const savedToday = Number(g.saved_today);
  const remaining = Math.max(0, +(target - saved).toFixed(2));
  const remainingAtDayStart = Math.max(0, target - Number(g.saved_before_today));
  const daily = g.daily_amount === null ? null : Number(g.daily_amount);
  const plan = daily ? 'daily' : g.target_date ? 'date' : 'none';
  const achieved = saved >= target;

  // Today's target is fixed at the start of the day, so saving more today doesn't move it
  let dailyTarget = 0;
  let daysLeft = null;
  let overdue = false;
  if (plan === 'daily') {
    dailyTarget = Math.min(daily, remainingAtDayStart);
  } else if (plan === 'date') {
    daysLeft = daysBetween(today, g.target_date) + 1;              // including today
    if (daysLeft < 1) { overdue = true; daysLeft = 1; }
    dailyTarget = Math.ceil(remainingAtDayStart / daysLeft);        // round up to whole rupees
  }
  dailyTarget = +dailyTarget.toFixed(2);
  const todayDone = achieved || (dailyTarget > 0 && savedToday >= dailyTarget);
  const leftToday = Math.max(0, +(dailyTarget - savedToday).toFixed(2));

  // When you'll finish if you keep to the plan
  let finishDate = null;
  if (!achieved && plan === 'daily') {
    const daysNeeded = Math.ceil(remaining / daily);
    finishDate = addDays(today, todayDone ? daysNeeded : daysNeeded - 1);
  } else if (plan === 'date') finishDate = g.target_date;

  // Streak: consecutive days you saved at least the daily amount
  const threshold = plan === 'daily' ? daily : plan === 'date' ? dailyTarget : 0.01;
  const hit = (amount) => amount > 0 && amount >= threshold - 0.005;
  let streak = 0;
  for (let i = todayDone && !achieved ? 0 : 1; i < HISTORY_DAYS; i++) {
    if (hit(days.get(addDays(today, -i)) || 0)) streak++;
    else break;
  }
  if (achieved && hit(savedToday)) streak++;

  const history = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(today, i - 13);
    const amount = days.get(date) || 0;
    return { date, amount, hit: hit(amount) };
  });

  return {
    id: g.id, name: g.name, icon: g.icon, color: g.color,
    target, saved, remaining,
    percent: Math.min(100, Math.round((saved / target) * 1000) / 10),
    plan, dailyAmount: daily, targetDate: g.target_date,
    dailyTarget, savedToday, leftToday, todayDone,
    daysLeft, overdue, finishDate, streak, history,
    achieved, achievedAt: g.achieved_at, createdAt: g.created_at,
    lastDailyDoneOn: g.last_daily_done_on, lastReminderOn: g.last_reminder_on,
  };
}

async function getGoals(db = pool) {
  const { rows } = await db.query(`${GOAL_SELECT} GROUP BY g.id ORDER BY g.achieved_at NULLS FIRST, g.created_at`);
  const days = await dailyTotals(rows.map((r) => r.id), db);
  return rows.map((r) => shapeGoal(r, days.get(r.id)));
}

async function getGoal(id, db = pool) {
  const { rows: [row] } = await db.query(`${GOAL_SELECT} WHERE g.id = $1 GROUP BY g.id`, [id]);
  if (!row) return null;
  const days = await dailyTotals([row.id], db);
  return shapeGoal(row, days.get(row.id));
}

const moneyFmt = (currency) => (n) =>
  `${currency}${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

async function addNotification(db, goalId, level, title, message) {
  const { rows: [n] } = await db.query(
    `INSERT INTO notifications (level, scope, goal_id, period, title, message)
     VALUES ($1, 'goal', $2, $3, $4, $5) RETURNING *`,
    [level, goalId, currentPeriod(), title, message]);
  return n;
}

/**
 * Sends a notification when a goal passes 25 / 50 / 75 / 100 %, and when
 * today's daily saving is done. Locks the goal row so nothing is sent twice.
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
    const money = moneyFmt(currency);
    const today = localDate(new Date());
    const reached = MILESTONES.filter((m) => goal.saved >= (goal.target * m) / 100).pop() || 0;
    const created = [];

    if (reached > locked.milestone_notified) {
      const done = reached === 100;
      created.push(await addNotification(client, goalId, 'goal',
        done ? `🎉 Goal reached: ${goal.icon} ${goal.name}` : `${goal.icon} ${goal.name} is ${reached}% funded`,
        done ? `You saved ${money(goal.saved)} — your ${money(goal.target)} goal is complete!`
             : `${money(goal.saved)} saved of ${money(goal.target)}. ${money(goal.remaining)} to go.`));
    }
    if (reached !== locked.milestone_notified) {
      // Moving down (a withdrawal) resets it, so reaching the milestone again re-notifies.
      await client.query(
        `UPDATE goals SET milestone_notified = $2::smallint,
                achieved_at = CASE WHEN $2::smallint = 100 THEN COALESCE(achieved_at, now()) ELSE NULL END
          WHERE id = $1`, [goalId, reached]);
    }

    // Today's daily saving done (once per day; the "goal reached" message covers the last day)
    if (goal.todayDone && !goal.achieved && goal.dailyTarget > 0 && goal.lastDailyDoneOn !== today) {
      const streak = goal.streak > 1 ? ` 🔥 ${goal.streak}-day streak!` : '';
      created.push(await addNotification(client, goalId, 'goal',
        `✅ Today's saving done: ${goal.icon} ${goal.name}`,
        `You saved ${money(goal.savedToday)} today.${streak} ${money(goal.remaining)} to go.`));
      await client.query('UPDATE goals SET last_daily_done_on = CURRENT_DATE WHERE id = $1', [goalId]);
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

/** Evening nudge for goals whose daily saving isn't done yet. Runs every few minutes. */
async function remindGoals() {
  if (new Date().getHours() < REMINDER_HOUR) return [];
  const today = localDate(new Date());
  const { rows: [{ currency }] } = await pool.query('SELECT currency FROM app_settings WHERE id = 1');
  const money = moneyFmt(currency);
  const created = [];
  for (const g of await getGoals()) {
    if (g.achieved || g.todayDone || g.dailyTarget <= 0 || g.lastReminderOn === today) continue;
    // Claim today's reminder first so two servers can't both send it
    const { rowCount } = await pool.query(
      `UPDATE goals SET last_reminder_on = CURRENT_DATE
        WHERE id = $1 AND (last_reminder_on IS NULL OR last_reminder_on < CURRENT_DATE)`, [g.id]);
    if (!rowCount) continue;
    const keep = g.streak > 0 ? ` Keep your 🔥 ${g.streak}-day streak going.` : '';
    created.push(await addNotification(pool, g.id, 'reminder',
      `⏰ Save ${money(g.leftToday)} today for ${g.icon} ${g.name}`,
      `You've saved ${money(g.savedToday)} of today's ${money(g.dailyTarget)}.${keep}`));
  }
  return created;
}

// ---- Routes ----------------------------------------------------------------
const router = express.Router();

function parseGoalBody(body) {
  const name = String(body.name || '').trim().slice(0, 60);
  const target = toAmount(body.target_amount);
  const date = body.target_date || null;
  const daily = body.daily_amount === null || body.daily_amount === undefined || body.daily_amount === ''
    ? null : toAmount(body.daily_amount);
  if (!name) return { error: 'name is required' };
  if (!(target > 0)) return { error: 'target_amount must be greater than 0' };
  if (date && !isDate(date)) return { error: 'target_date must be YYYY-MM-DD' };
  if (date && date < localDate(new Date())) return { error: 'target_date must be today or later' };
  if (daily !== null && !(daily > 0)) return { error: 'daily_amount must be greater than 0' };
  // One plan at a time: a daily amount wins over a date
  return { name, target, date: daily ? null : date, daily, icon: body.icon || null, color: body.color || null };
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
    `INSERT INTO goals (name, icon, color, target_amount, target_date, daily_amount)
     VALUES ($1, COALESCE($2, '🎯'), COALESCE($3, '#6c5ce7'), $4, $5, $6) RETURNING id`,
    [g.name, g.icon, g.color, g.target, g.date, g.daily]);
  res.status(201).json(await getGoal(row.id));
}));

router.put('/goals/:id', wrap(async (req, res) => {
  const g = parseGoalBody(req.body);
  if (g.error) return bad(res, g.error);
  const { rowCount } = await pool.query(
    `UPDATE goals SET name = $2, icon = COALESCE($3, icon), color = COALESCE($4, color),
                      target_amount = $5, target_date = $6, daily_amount = $7
      WHERE id = $1`, [req.params.id, g.name, g.icon, g.color, g.target, g.date, g.daily]);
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
  if (withdraw && amount > goal.saved) return bad(res, `You only have ₹${goal.saved.toLocaleString('en-IN')} saved in this goal`);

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

module.exports = { router, checkGoal, getGoals, remindGoals };
