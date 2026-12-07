require('dotenv').config();
require('./db'); // sets TZ before anything reads the clock
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const { pool, createListenerClient } = require('./db');
const { migrate } = require('./migrate');
const { checkBudgets, currentPeriod } = require('./budget');
const routes = require('./routes');
const goals = require('./goals');
const auth = require('./auth');
const importer = require('./importer');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.set('io', io);
app.set('trust proxy', 1); // behind Render/Railway's HTTPS proxy

app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api', auth.router);         // /api/auth, /api/login, /api/logout
app.use('/api', importer.publicRouter); // /api/import/sms|email|bank: phone forwards bank alerts (import token)
app.use('/api', auth.requireAuth);    // everything below needs the password (if APP_PASSWORD is set)
app.use('/api', routes);
app.use('/api', goals.router);
app.use('/api', importer.router);

// Serve the built React app (client/dist). In development use `npm run dev:client`.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get(/^\/(?!api|socket\.io).*/, (_req, res, next) =>
  res.sendFile(path.join(clientDist, 'index.html'), (err) => err && next()));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

io.use(auth.socketAuth);
io.on('connection', async (socket) => {
  const { rows: [{ count }] } = await pool.query(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE NOT is_read');
  socket.emit('notifications:unread', count);
});

// ---------------------------------------------------------------------------
// PostgreSQL LISTEN -> budget check -> Socket.io push
// Checks run one at a time so bursts of changes are handled in order.
// ---------------------------------------------------------------------------
let queue = Promise.resolve();
function handleChange(periods, goalIds = []) {
  queue = queue.then(async () => {
    for (const id of goalIds) {
      const created = await goals.checkGoal(id);
      io.emit('goals:changed', { id });
      for (const n of created) io.emit('notification', n);
    }
    for (const period of periods) {
      const created = await checkBudgets(period);
      io.emit('budget:changed', { period });
      for (const n of created) io.emit('notification', n);
    }
    if (periods.length || goalIds.length) {
      const { rows: [{ count }] } = await pool.query(
        'SELECT COUNT(*)::int AS count FROM notifications WHERE NOT is_read');
      io.emit('notifications:unread', count);
    }
  }).catch((err) => console.error('Budget check failed:', err));
}

async function startListener() {
  const client = createListenerClient();
  client.on('notification', (msg) => {
    let payload;
    try { payload = JSON.parse(msg.payload); } catch { return; }
    const periods = new Set();
    if (payload.kind === 'goal') {
      return handleChange([], [payload.goal_id]);
    }
    if (payload.kind === 'expense') {
      periods.add(payload.period);
      if (payload.old_period) periods.add(payload.old_period);
    } else {
      // A budget/limit changed: re-check the current month.
      periods.add(currentPeriod());
    }
    handleChange([...periods]);
  });
  client.on('error', (err) => {
    console.error('LISTEN connection lost, reconnecting in 3s:', err.message);
    client.end().catch(() => {});
    setTimeout(() => startListener().catch((e) => console.error(e.message)), 3000);
  });
  await client.connect();
  await client.query('LISTEN budget_events');
  console.log('Listening for PostgreSQL budget_events');
}

(async () => {
  await migrate();
  await startListener();
  // Catch up on anything that changed while the server was down.
  // Evening reminders for daily savings that aren't done yet
  setInterval(() => {
    goals.remindGoals()
      .then(async (created) => {
        for (const n of created) io.emit('notification', n);
        if (created.length) {
          const { rows: [{ count }] } = await pool.query('SELECT COUNT(*)::int AS count FROM notifications WHERE NOT is_read');
          io.emit('notifications:unread', count);
        }
      })
      .catch((err) => console.error('Reminder check failed:', err));
  }, 5 * 60 * 1000);

  const { rows } = await pool.query('SELECT id FROM goals');
  handleChange([currentPeriod()], rows.map((r) => r.id));
  server.listen(PORT, () => {
    console.log(`Budget tracker running on http://localhost:${PORT}`);
    if (!auth.passwordEnabled) console.warn('APP_PASSWORD is not set: the app is open to anyone who can reach it.');
  });
})().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
