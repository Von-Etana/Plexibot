CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  email text UNIQUE NOT NULL,
  role text DEFAULT 'user' CHECK(role IN ('user','admin')) NOT NULL,
  paper_completed_at timestamptz,
  disclosed_at timestamptz
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  token_hash text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (user_id, created_at);

CREATE TABLE exchange_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  venue text NOT NULL,
  mode text DEFAULT 'paper' CHECK(mode IN ('paper','sandbox')) NOT NULL,
  label text NOT NULL,
  UNIQUE(id,user_id)
);
CREATE INDEX ON exchange_accounts (user_id, created_at);

CREATE TABLE api_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid REFERENCES exchange_accounts(id) UNIQUE NOT NULL,
  envelope jsonb NOT NULL,
  withdrawals_enabled boolean CHECK(withdrawals_enabled = false) NOT NULL
);

CREATE TABLE strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL
);

CREATE TABLE strategy_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  strategy_id uuid REFERENCES strategies(id) NOT NULL,
  user_id uuid REFERENCES users(id) NOT NULL,
  params jsonb NOT NULL,
  timeframe text NOT NULL,
  UNIQUE(id,user_id),
  UNIQUE(id,strategy_id)
);
CREATE INDEX ON strategy_configs (strategy_id, created_at);
CREATE INDEX ON strategy_configs (user_id, created_at);

CREATE TABLE bots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  account_id uuid REFERENCES exchange_accounts(id) NOT NULL,
  config_id uuid REFERENCES strategy_configs(id) NOT NULL,
  strategy_id uuid REFERENCES strategies(id) NOT NULL,
  status text DEFAULT 'paused' NOT NULL,
  FOREIGN KEY(account_id,user_id) REFERENCES exchange_accounts(id,user_id),
  FOREIGN KEY(config_id,user_id) REFERENCES strategy_configs(id,user_id),
  FOREIGN KEY(config_id,strategy_id) REFERENCES strategy_configs(id,strategy_id),
  UNIQUE(id,strategy_id)
);
CREATE INDEX ON bots (user_id, created_at);
CREATE INDEX ON bots (account_id, created_at);
CREATE INDEX ON bots (config_id, created_at);
CREATE INDEX ON bots (strategy_id, created_at);

CREATE TABLE signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  bot_id uuid REFERENCES bots(id) NOT NULL,
  symbol text NOT NULL,
  intent text NOT NULL,
  details jsonb NOT NULL,
  UNIQUE(id,bot_id)
);
CREATE INDEX ON signals (bot_id, created_at);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  signal_id uuid REFERENCES signals(id),
  bot_id uuid REFERENCES bots(id) NOT NULL,
  symbol text NOT NULL,
  side text CHECK(side IN ('buy','sell')) NOT NULL,
  quantity numeric CHECK(quantity>0) NOT NULL,
  status text NOT NULL,
  idempotency_key text UNIQUE NOT NULL,
  FOREIGN KEY(signal_id,bot_id) REFERENCES signals(id,bot_id)
);
CREATE INDEX ON orders (signal_id, created_at);
CREATE INDEX ON orders (bot_id, created_at);

CREATE TABLE fills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid REFERENCES orders(id) NOT NULL,
  external_id text NOT NULL,
  quantity numeric CHECK(quantity>0) NOT NULL,
  price numeric CHECK(price>0) NOT NULL,
  rebate_ref text,
  UNIQUE(order_id,external_id)
);
CREATE INDEX ON fills (order_id, created_at);

CREATE TABLE positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  bot_id uuid REFERENCES bots(id) NOT NULL,
  strategy_id uuid REFERENCES strategies(id) NOT NULL,
  symbol text NOT NULL,
  side text CHECK(side IN ('long','short')) NOT NULL,
  quantity numeric CHECK(quantity>=0) NOT NULL,
  entry_price numeric CHECK(entry_price>0) NOT NULL,
  initial_r numeric CHECK(initial_r>0) NOT NULL,
  stop_price numeric CHECK(stop_price>0) NOT NULL,
  partial_closed boolean DEFAULT false NOT NULL,
  FOREIGN KEY(bot_id,strategy_id) REFERENCES bots(id,strategy_id)
);
CREATE INDEX ON positions (bot_id, created_at);
CREATE INDEX ON positions (strategy_id, created_at);

CREATE TABLE position_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  position_id uuid REFERENCES positions(id) NOT NULL,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  idempotency_key text UNIQUE NOT NULL
);
CREATE INDEX ON position_events (position_id, created_at);

CREATE TABLE equity_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid REFERENCES exchange_accounts(id) NOT NULL,
  equity numeric NOT NULL,
  currency text NOT NULL
);
CREATE INDEX ON equity_snapshots (account_id, created_at);

CREATE TABLE risk_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  bot_id uuid REFERENCES bots(id) NOT NULL,
  reason text NOT NULL,
  details jsonb NOT NULL
);
CREATE INDEX ON risk_events (bot_id, created_at);

CREATE TABLE kill_switch_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id),
  bot_id uuid REFERENCES bots(id),
  scope text CHECK(scope IN ('platform','user','bot','strategy')) NOT NULL,
  strategy_id uuid REFERENCES strategies(id),
  enabled boolean NOT NULL,
  reason text NOT NULL
);
CREATE INDEX ON kill_switch_events (user_id, created_at);
CREATE INDEX ON kill_switch_events (bot_id, created_at);
CREATE INDEX ON kill_switch_events (strategy_id, created_at);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  plan text NOT NULL,
  provider text NOT NULL,
  external_id text NOT NULL,
  status text NOT NULL,
  UNIQUE(provider,external_id)
);
CREATE INDEX ON subscriptions (user_id, created_at);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  subscription_id uuid REFERENCES subscriptions(id) NOT NULL,
  amount numeric CHECK(amount>=0) NOT NULL,
  currency text NOT NULL,
  external_id text NOT NULL,
  UNIQUE(subscription_id,external_id)
);
CREATE INDEX ON invoices (subscription_id, created_at);

CREATE TABLE commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  invoice_id uuid REFERENCES invoices(id),
  previous_high numeric NOT NULL,
  ending_equity numeric NOT NULL,
  fee numeric CHECK(fee>=0) NOT NULL,
  period_end date NOT NULL,
  UNIQUE(user_id,period_end)
);
CREATE INDEX ON commission_ledger (user_id, created_at);
CREATE INDEX ON commission_ledger (invoice_id, created_at);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  channel text NOT NULL,
  message text NOT NULL,
  delivered_at timestamptz
);
CREATE INDEX ON notifications (user_id, created_at);

CREATE TABLE telegram_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) UNIQUE NOT NULL,
  chat_id bigint UNIQUE NOT NULL
);

CREATE TABLE agent_tool_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  tool text NOT NULL,
  reason text NOT NULL,
  outcome text NOT NULL
);
CREATE INDEX ON agent_tool_calls (user_id, created_at);

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id),
  action text NOT NULL,
  details jsonb NOT NULL
);
CREATE INDEX ON audit_log (user_id, created_at);
CREATE TABLE candles (
  venue text NOT NULL, symbol text NOT NULL, timeframe text NOT NULL, time timestamptz NOT NULL,
  open numeric NOT NULL, high numeric NOT NULL, low numeric NOT NULL, close numeric NOT NULL,
  volume numeric NOT NULL CHECK(volume >= 0),
  CHECK(low > 0 AND low <= least(open,close) AND high >= greatest(open,close)),
  PRIMARY KEY(venue,symbol,timeframe,time)
);
SELECT create_hypertable('candles','time');
