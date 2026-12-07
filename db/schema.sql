-- Budget Tracker schema (idempotent: safe to run more than once)

CREATE TABLE IF NOT EXISTS app_settings (
  id              INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  monthly_budget  NUMERIC(12,2) NOT NULL DEFAULT 30000 CHECK (monthly_budget >= 0),
  currency        TEXT NOT NULL DEFAULT '₹'
);
INSERT INTO app_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS categories (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL UNIQUE,
  icon           TEXT NOT NULL DEFAULT '💸',
  color          TEXT NOT NULL DEFAULT '#0066ee',
  monthly_limit  NUMERIC(12,2) CHECK (monthly_limit IS NULL OR monthly_limit >= 0),
  sort_order     INT NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expenses (
  id           SERIAL PRIMARY KEY,
  category_id  INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  note         TEXT NOT NULL DEFAULT '',
  spent_on     DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_spent_on_idx ON expenses (spent_on);
CREATE INDEX IF NOT EXISTS expenses_category_idx ON expenses (category_id, spent_on);

-- Notification feed shown in the app
CREATE TABLE IF NOT EXISTS notifications (
  id           SERIAL PRIMARY KEY,
  level        TEXT NOT NULL CHECK (level IN ('warning', 'over')),
  scope        TEXT NOT NULL CHECK (scope IN ('total', 'category')),
  category_id  INT REFERENCES categories(id) ON DELETE CASCADE,
  period       CHAR(7) NOT NULL,              -- 'YYYY-MM'
  title        TEXT NOT NULL,
  message      TEXT NOT NULL,
  is_read      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications (created_at DESC);

-- Remembers the last alert level per budget per month so we only notify when
-- a threshold is newly crossed (0 = ok, 1 = warning, 2 = over).
CREATE TABLE IF NOT EXISTS alert_state (
  scope_key  TEXT NOT NULL,                   -- 'total' or 'category:<id>'
  period     CHAR(7) NOT NULL,
  level      SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (scope_key, period)
);

-- ---------------------------------------------------------------------------
-- Real-time: PostgreSQL LISTEN/NOTIFY.
-- Any change to expenses / budgets (from the API, psql, another service...)
-- fires pg_notify. The Node server LISTENs, re-checks budgets and pushes the
-- result to browsers over Socket.io.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_expense_change() RETURNS trigger AS $$
DECLARE
  rec RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN rec := OLD; ELSE rec := NEW; END IF;
  PERFORM pg_notify('budget_events', json_build_object(
    'kind', 'expense',
    'op', TG_OP,
    'period', to_char(rec.spent_on, 'YYYY-MM'),
    'old_period', CASE WHEN TG_OP = 'UPDATE' THEN to_char(OLD.spent_on, 'YYYY-MM') END
  )::text);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS expenses_notify ON expenses;
CREATE TRIGGER expenses_notify
  AFTER INSERT OR UPDATE OR DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION notify_expense_change();

CREATE OR REPLACE FUNCTION notify_budget_change() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('budget_events', json_build_object(
    'kind', 'budget', 'op', TG_OP, 'table', TG_TABLE_NAME
  )::text);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS categories_notify ON categories;
CREATE TRIGGER categories_notify
  AFTER INSERT OR UPDATE OR DELETE ON categories
  FOR EACH STATEMENT EXECUTE FUNCTION notify_budget_change();

DROP TRIGGER IF EXISTS settings_notify ON app_settings;
CREATE TRIGGER settings_notify
  AFTER UPDATE ON app_settings
  FOR EACH STATEMENT EXECUTE FUNCTION notify_budget_change();

-- Starter categories (only if the table is empty)
INSERT INTO categories (name, icon, color, monthly_limit, sort_order)
SELECT * FROM (VALUES
  ('Food & Dining',  '🍔', '#f59e0b', 8000.00, 1),
  ('Transport',      '🚗', '#3b82f6', 3000.00, 2),
  ('Shopping',       '🛍️', '#ec4899', 5000.00, 3),
  ('Bills',          '🧾', '#8b5cf6', 6000.00, 4),
  ('Entertainment',  '🎬', '#10b981', 2000.00, 5),
  ('Other',          '📦', '#6b7280', NULL,   6)
) AS v(name, icon, color, monthly_limit, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM categories);

-- ---------------------------------------------------------------------------
-- Savings goals
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS goals (
  id                  SERIAL PRIMARY KEY,
  name                TEXT NOT NULL,
  icon                TEXT NOT NULL DEFAULT '🎯',
  color               TEXT NOT NULL DEFAULT '#0066ee',
  target_amount       NUMERIC(12,2) NOT NULL CHECK (target_amount > 0),
  target_date         DATE,
  milestone_notified  SMALLINT NOT NULL DEFAULT 0,   -- 0, 25, 50, 75 or 100
  achieved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Positive amount = money saved, negative = money taken out
CREATE TABLE IF NOT EXISTS goal_contributions (
  id              SERIAL PRIMARY KEY,
  goal_id         INT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  amount          NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  note            TEXT NOT NULL DEFAULT '',
  contributed_on  DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goal_contributions_goal_idx ON goal_contributions (goal_id, contributed_on);

-- Notifications can now also be about goals
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS goal_id INT REFERENCES goals(id) ON DELETE CASCADE;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_level_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_level_check CHECK (level IN ('warning', 'over', 'goal'));
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_scope_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_scope_check CHECK (scope IN ('total', 'category', 'goal'));

CREATE OR REPLACE FUNCTION notify_goal_change() RETURNS trigger AS $$
DECLARE
  rec RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN rec := OLD; ELSE rec := NEW; END IF;
  PERFORM pg_notify('budget_events', json_build_object(
    'kind', 'goal',
    'op', TG_OP,
    -- read via jsonb: plpgsql can't reference rec.goal_id when rec is a goals row
    'goal_id', (to_jsonb(rec) ->> CASE WHEN TG_TABLE_NAME = 'goals' THEN 'id' ELSE 'goal_id' END)::int
  )::text);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS goal_contributions_notify ON goal_contributions;
CREATE TRIGGER goal_contributions_notify
  AFTER INSERT OR UPDATE OR DELETE ON goal_contributions
  FOR EACH ROW EXECUTE FUNCTION notify_goal_change();

-- Only user-facing columns: the server's own milestone bookkeeping must not re-fire it
DROP TRIGGER IF EXISTS goals_notify ON goals;
CREATE TRIGGER goals_notify
  AFTER INSERT OR DELETE OR UPDATE OF name, icon, color, target_amount, target_date ON goals
  FOR EACH ROW EXECUTE FUNCTION notify_goal_change();

-- ---------------------------------------------------------------------------
-- Automatic import of bank debits (from forwarded SMS / email alerts, or a
-- bank-data provider later). Imported rows are ordinary expenses, so the
-- existing trigger fires and budget alerts work exactly the same.
-- ---------------------------------------------------------------------------
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';   -- manual | sms | email | bank
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS merchant TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS external_id TEXT;                       -- bank ref / message hash, for de-duplication
CREATE UNIQUE INDEX IF NOT EXISTS expenses_external_id_idx ON expenses (external_id) WHERE external_id IS NOT NULL;

-- Secret token your phone sends with each forwarded alert (no login cookie on a phone automation)
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS import_token TEXT NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text);

-- "If the merchant/message contains <keyword>, use <category>"
CREATE TABLE IF NOT EXISTS category_rules (
  id           SERIAL PRIMARY KEY,
  keyword      TEXT NOT NULL,
  category_id  INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS category_rules_keyword_idx ON category_rules (lower(keyword));

-- Every message received, so you can see what was imported or skipped and why
CREATE TABLE IF NOT EXISTS imported_messages (
  id          SERIAL PRIMARY KEY,
  source      TEXT NOT NULL,
  raw_text    TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('imported', 'ignored', 'duplicate', 'failed')),
  reason      TEXT,
  expense_id  INT REFERENCES expenses(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS imported_messages_created_idx ON imported_messages (created_at DESC);

-- Starter rules (only when there are none yet), matched to the starter categories by name
INSERT INTO category_rules (keyword, category_id)
SELECT r.keyword, c.id
  FROM (VALUES
    ('swiggy', 'Food & Dining'), ('zomato', 'Food & Dining'), ('restaurant', 'Food & Dining'),
    ('cafe', 'Food & Dining'), ('starbucks', 'Food & Dining'), ('mcdonald', 'Food & Dining'),
    ('domino', 'Food & Dining'), ('kfc', 'Food & Dining'), ('grocer', 'Food & Dining'),
    ('bigbasket', 'Food & Dining'), ('blinkit', 'Food & Dining'), ('zepto', 'Food & Dining'),
    ('doordash', 'Food & Dining'), ('ubereats', 'Food & Dining'), ('walmart', 'Food & Dining'),
    ('uber', 'Transport'), ('ola', 'Transport'), ('lyft', 'Transport'), ('rapido', 'Transport'),
    ('metro', 'Transport'), ('irctc', 'Transport'), ('petrol', 'Transport'), ('fuel', 'Transport'),
    ('shell', 'Transport'), ('fastag', 'Transport'),
    ('amazon', 'Shopping'), ('flipkart', 'Shopping'), ('myntra', 'Shopping'), ('ajio', 'Shopping'),
    ('target', 'Shopping'), ('ikea', 'Shopping'), ('nykaa', 'Shopping'),
    ('electricity', 'Bills'), ('airtel', 'Bills'), ('jio', 'Bills'), ('vodafone', 'Bills'),
    ('broadband', 'Bills'), ('insurance', 'Bills'), ('rent', 'Bills'), ('bescom', 'Bills'),
    ('verizon', 'Bills'), ('at&t', 'Bills'),
    ('netflix', 'Entertainment'), ('spotify', 'Entertainment'), ('hotstar', 'Entertainment'),
    ('bookmyshow', 'Entertainment'), ('prime video', 'Entertainment'), ('youtube', 'Entertainment'),
    ('steam', 'Entertainment'), ('pvr', 'Entertainment')
  ) AS r(keyword, category_name)
  JOIN categories c ON c.name = r.category_name
 WHERE NOT EXISTS (SELECT 1 FROM category_rules);

-- ---------------------------------------------------------------------------
-- Daily saving for goals: either a fixed amount per day, or a target date
-- from which the daily amount is calculated.
-- ---------------------------------------------------------------------------
ALTER TABLE goals ADD COLUMN IF NOT EXISTS daily_amount NUMERIC(12,2) CHECK (daily_amount IS NULL OR daily_amount > 0);
ALTER TABLE goals ADD COLUMN IF NOT EXISTS last_daily_done_on DATE;   -- day we last sent "today's saving done"
ALTER TABLE goals ADD COLUMN IF NOT EXISTS last_reminder_on DATE;     -- day we last sent the evening reminder

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_level_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_level_check CHECK (level IN ('warning', 'over', 'goal', 'reminder'));

DROP TRIGGER IF EXISTS goals_notify ON goals;
CREATE TRIGGER goals_notify
  AFTER INSERT OR DELETE OR UPDATE OF name, icon, color, target_amount, target_date, daily_amount ON goals
  FOR EACH ROW EXECUTE FUNCTION notify_goal_change();
