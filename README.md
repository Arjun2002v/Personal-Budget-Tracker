# Budget Tracker

A minimal, mobile-first budget tracker made for India: amounts are in **₹** with Indian digit grouping
(₹1,00,000) and dates are in IST. You get a month calendar of your spending, **daily saving goals** with
streaks, and **real-time notifications** when you go over budget or finish your daily saving.

![Home](screenshots/1-home.png)

| Layer     | Tech |
|-----------|------|
| Front end | React 19 + Vite |
| Back end  | Node.js + Express |
| Database  | PostgreSQL (triggers + `LISTEN/NOTIFY`) |
| Real time | Socket.io |

## Features
- **Home**: what you've spent this month as one big number, plus a daily spending chart. There is one bar per day,
  green when you were under your daily budget, amber when close, red when over, and a dashed line marks
  the ₹/day allowance (tap a bar to see its day). Four stat cards follow: left to spend, spent today, saved today
  and top category. Below them come today's savings per goal and category limits.
- **Calendar**: a month grid with a coloured dot under each day (under, close or over the daily budget).
  Tap a day to see that day's expenses.
- **Daily saving goals**: save towards something by putting a little aside every day. Pick one of two plans:
  - *Save daily*: you choose the amount (e.g. ₹300/day) and the app works out when you'll reach the target.
  - *By a date*: you choose the date and the app works out how much to save each day. The amount is recalculated
    each morning, so it goes up after a missed day and down after saving extra.

  Each goal card shows today's amount, a one-tap **Save ₹X** button, a 🔥 streak and the last 14 days.
  You get a notification when today's saving is done, one at 25/50/75/100%, and an evening reminder
  (at `REMINDER_HOUR`, 8 pm by default) if you haven't saved yet.
- **Add expense** sheet: before you save, it warns you if the expense will put you over a limit.
- **Alerts**:
  - 🟠 *Heads up* when a category or the whole month reaches 80% (`WARN_THRESHOLD`)
  - 🔴 *Over budget* when you go past a limit
  - 🟢 Goal milestones and "today's saving done"; ⚫ evening saving reminders
  - Shown as in-app toasts and a badge count, and optionally as phone notifications
    (turn them on from the Alerts tab).
- **Auto-track bank debits**: forward your bank's debit alerts (SMS or email) from your phone and each one
  becomes an expense automatically: amount, merchant and category (from keyword rules you can edit).
  Credits, OTPs, reminders and declined payments are skipped, and the same alert is never counted twice.
  Imported expenses trigger the same live over-budget alerts.
- **Settings** (⚙️): monthly budget (default ₹30,000), per-category limits, auto-import setup.

| Home | Calendar | Daily goals | New goal |
|---|---|---|---|
| ![](screenshots/1-home.png) | ![](screenshots/2-calendar.png) | ![](screenshots/3-goals.png) | ![](screenshots/4-new-goal.png) |

## How the real-time notifications work

```
API / psql / any client ──INSERT/UPDATE/DELETE──▶ PostgreSQL
                                                     │ trigger → pg_notify('budget_events')
                                                     ▼
                         Express server (LISTEN budget_events)
                           • recomputes totals for the affected month / goal
                           • creates a notification if a threshold was newly crossed
                             (alert_state / milestone_notified + SELECT … FOR UPDATE ⇒ no duplicates)
                                                     │ Socket.io
                                                     ▼
                          every open browser: toast + badge + live UI refresh
```

Because the triggers live in the database, even a row inserted directly with `psql`
shows up in the app instantly and fires an alert. Alerts fire only when a level goes **up**.
If you drop back under a limit (you delete an expense or withdraw from a goal), the state resets,
so crossing the limit again alerts you again.

## Run it

Requirements: Node 18+ and PostgreSQL 13+.

```bash
# 1. Start Postgres (or use your own and edit .env)
docker compose up -d

# 2. Configure
cp .env.example .env   # set APP_PASSWORD if others can reach it

# 3. Install, create tables, build the React app
npm run setup

# 4. Start
npm start            # → http://localhost:3000
```

Development with hot reload (two terminals):

```bash
npm run dev          # API + Socket.io on :3000
npm run dev:client   # React on :5173 (proxies /api and /socket.io to :3000)
```

## Use it on your phone (deploy to Render, free)

1. Go to <https://dashboard.render.com> and sign in with GitHub.
2. Click **New → Blueprint**, choose this repository and click **Apply**.
   Render reads `render.yaml` and creates the web app **and** a PostgreSQL database.
3. When asked, fill in:
   - `APP_PASSWORD`: the password you'll use to open the app
   - `TZ`: your time zone (default `Asia/Kolkata`, IST)
4. Wait for the first deploy to finish (a few minutes), then open the `https://budget-tracker-xxxx.onrender.com` link on your phone and log in.
5. Install it like an app:
   - **iPhone (Safari):** Share → **Add to Home Screen**
   - **Android (Chrome):** ⋮ menu → **Add to Home screen** / **Install app**

Free-tier notes: the free web service sleeps after ~15 minutes without visits, so the first open
can take up to a minute. Render's free PostgreSQL database expires after 30 days unless you upgrade it.
To keep your data, upgrade the database to a paid plan or move it to another Postgres host
(set `DATABASE_URL`, plus `DATABASE_SSL=true` if that host needs it).

## Auto-tracking bank debits

No bank login, KYC or paid data provider is needed: the app reads the debit alerts your bank already sends you.

1. Open ⚙️ → **Auto-track bank debits** and copy the **Webhook URL** and **Import token**.
2. Make your phone forward debit alerts there:
   - **Android:** an SMS-forwarding app (e.g. “SMS Forwarder”) → rule for your bank's sender →
     HTTP POST to the URL with body `{"text": "<message>"}` and header `X-Import-Token: <token>`
     (or append `?token=<token>` to the URL).
   - **iPhone:** Shortcuts → Automation → **Message** from your bank → *Run immediately* →
     **Get Contents of URL** (POST, header `X-Import-Token`, JSON body `text` = message content).
   - **Email alerts:** any automation (Zapier, Make, IFTTT, Google Apps Script) that POSTs the email body to `/api/import/email`.
3. Use **Test with a message** on the same screen to check that your bank's alert format is read correctly.

```bash
curl -X POST https://YOUR-APP/api/import/sms \
  -H "X-Import-Token: YOUR_TOKEN" -H "Content-Type: application/json" \
  -d '{"text":"Rs.450.00 debited from A/c XX1234 to VPA swiggy@icici (UPI Ref No 334512345678)"}'
```

The app stores amounts in the currency set in ⚙️ (it doesn't convert currencies), so set the currency symbol to your bank's
currency (e.g. ₹). The parser is tested on common Indian, US and UK alert formats (`npm test`); if your bank's format
isn't read, paste it into **Test with a message** and adjust `src/parser.js`.
Later, a bank-data provider (Plaid, Setu, TrueLayer…) can feed the same `importMessage()` function in `src/importer.js`.

## API

| Method | Path | Body / query |
|---|---|---|
| GET | `/api/summary?period=YYYY-MM` | |
| GET | `/api/daily?period=YYYY-MM` | total and count for every day of the month |
| GET | `/api/expenses?date=YYYY-MM-DD` or `?period=YYYY-MM` | |
| POST | `/api/expenses` | `{ category_id, amount, note?, spent_on? }` |
| DELETE | `/api/expenses/:id` | |
| GET/POST | `/api/categories` | `{ name, icon?, color?, monthly_limit? }` |
| PUT/DELETE | `/api/categories/:id` | |
| GET/PUT | `/api/settings` | `{ monthly_budget, currency }` |
| GET/POST | `/api/goals` | `{ name, target_amount, daily_amount? \| target_date?, icon?, color? }` |
| GET/PUT/DELETE | `/api/goals/:id` | GET includes contribution history |
| POST | `/api/goals/:id/contributions` | `{ amount, type: "deposit" \| "withdraw", note?, contributed_on? }` |
| DELETE | `/api/contributions/:id` | |
| POST | `/api/import/sms` · `/api/import/email` | `{ text }` + `X-Import-Token` header (no login needed) |
| GET | `/api/import/settings` | token + recent alerts received |
| POST | `/api/import/preview` · `/api/import/test` | `{ text }` |
| GET/POST/DELETE | `/api/rules` | `{ keyword, category_id }` |
| GET | `/api/notifications` | |
| POST | `/api/notifications/read-all` | |

Socket.io events sent to clients: `notification`, `notifications:unread`, `budget:changed`, `goals:changed`.

## Notes
- Single user, protected by one password (`APP_PASSWORD`). To support several users, add a `user_id` to each table and put each user's sockets in their own room.
- If you run several server instances, each one receives the Postgres notifications and the row locks prevent
  duplicate alerts. To fan each notification out to every instance's sockets, add `@socket.io/postgres-adapter`.

## Project layout
```
db/schema.sql        tables, triggers, seed categories (safe to re-run)
src/server.js        Express + Socket.io + Postgres LISTEN loop
src/budget.js        monthly summary + over-budget detection
src/goals.js         daily saving goals: plans, streaks, milestones, reminders
src/routes.js        expenses, categories, settings, notifications API
src/parser.js        reads bank debit alerts (amount, merchant, reference)
src/importer.js      turns alerts into expenses + auto-import API
src/auth.js          password login
test/                parser tests (npm test)
client/              React app (Vite)
screenshots/         screenshots of the app
```
