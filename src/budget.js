const { pool } = require('./db');

const WARN_THRESHOLD = Math.min(100, Math.max(1, Number(process.env.WARN_THRESHOLD) || 80)) / 100;

const LEVEL = { OK: 0, WARNING: 1, OVER: 2 };

function currentPeriod(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function isValidPeriod(p) {
  return typeof p === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
}

function levelFor(spent, limit) {
  if (limit === null || limit === undefined) return LEVEL.OK; // no limit set
  if (spent > limit) return LEVEL.OVER;
  if (limit > 0 && spent >= limit * WARN_THRESHOLD) return LEVEL.WARNING;
  return LEVEL.OK;
}

const money = (currency, n) =>
  `${currency}${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Totals for a month: overall budget + every category's spend vs its limit. */
async function getSummary(period, db = pool) {
  const start = `${period}-01`;
  const [{ rows: [settings] }, { rows: cats }] = await Promise.all([
    db.query('SELECT monthly_budget, currency FROM app_settings WHERE id = 1'),
    db.query(
      `SELECT c.id, c.name, c.icon, c.color, c.monthly_limit, c.sort_order,
              COALESCE(SUM(e.amount), 0) AS spent
         FROM categories c
         LEFT JOIN expenses e
           ON e.category_id = c.id
          AND e.spent_on >= $1::date
          AND e.spent_on <  ($1::date + INTERVAL '1 month')
        GROUP BY c.id
        ORDER BY c.sort_order, c.id`,
      [start]
    ),
  ]);

  const budget = Number(settings.monthly_budget);
  const categories = cats.map((c) => {
    const spent = Number(c.spent);
    const limit = c.monthly_limit === null ? null : Number(c.monthly_limit);
    return {
      id: c.id, name: c.name, icon: c.icon, color: c.color, sort_order: c.sort_order,
      limit, spent,
      remaining: limit === null ? null : +(limit - spent).toFixed(2),
      level: levelFor(spent, limit),
    };
  });
  const spent = +categories.reduce((s, c) => s + c.spent, 0).toFixed(2);

  return {
    period,
    currency: settings.currency,
    budget,
    spent,
    remaining: +(budget - spent).toFixed(2),
    level: levelFor(spent, budget),
    warnThreshold: Math.round(WARN_THRESHOLD * 100),
    categories,
  };
}

/**
 * Compare spend with budgets for a month and create a notification whenever a
 * budget newly crosses the warning or over-budget threshold.
 * Uses SELECT ... FOR UPDATE so concurrent checks (or several server
 * instances) never send the same alert twice.
 * Returns the notifications that were created.
 */
async function checkBudgets(period) {
  const client = await pool.connect();
  const created = [];
  try {
    await client.query('BEGIN');
    const summary = await getSummary(period, client);
    const scopes = [
      { key: 'total', scope: 'total', categoryId: null, name: 'Monthly budget', icon: '💰',
        spent: summary.spent, limit: summary.budget, level: summary.level },
      ...summary.categories
        .filter((c) => c.limit !== null)
        .map((c) => ({ key: `category:${c.id}`, scope: 'category', categoryId: c.id,
          name: c.name, icon: c.icon, spent: c.spent, limit: c.limit, level: c.level })),
    ];

    for (const s of scopes) {
      await client.query(
        `INSERT INTO alert_state (scope_key, period, level) VALUES ($1, $2, 0)
         ON CONFLICT DO NOTHING`, [s.key, period]);
      const { rows: [state] } = await client.query(
        'SELECT level FROM alert_state WHERE scope_key = $1 AND period = $2 FOR UPDATE',
        [s.key, period]);

      if (s.level !== state.level) {
        await client.query(
          'UPDATE alert_state SET level = $3 WHERE scope_key = $1 AND period = $2',
          [s.key, period, s.level]);
      }
      // Only alert when the level goes UP (e.g. ok -> warning, warning -> over).
      // Dropping back down just resets the state so a later re-cross alerts again.
      if (s.level > state.level) {
        const cur = summary.currency;
        const pct = s.limit > 0 ? Math.round((s.spent / s.limit) * 100) : 100;
        const over = s.level === LEVEL.OVER;
        const title = over
          ? `${s.icon} Over budget: ${s.name}`
          : `${s.icon} Heads up: ${s.name} at ${pct}%`;
        const message = over
          ? `You've spent ${money(cur, s.spent)} of your ${money(cur, s.limit)} budget — ${money(cur, s.spent - s.limit)} over.`
          : `You've spent ${money(cur, s.spent)} of ${money(cur, s.limit)}. ${money(cur, s.limit - s.spent)} left this month.`;
        const { rows: [n] } = await client.query(
          `INSERT INTO notifications (level, scope, category_id, period, title, message)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [over ? 'over' : 'warning', s.scope, s.categoryId, period, title, message]);
        created.push(n);
      }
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

module.exports = { getSummary, checkBudgets, currentPeriod, isValidPeriod, LEVEL };
