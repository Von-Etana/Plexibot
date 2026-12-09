ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS interval text NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS current_period_start timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  ADD COLUMN IF NOT EXISTS grace_until timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0;

ALTER TABLE commission_ledger
  ADD COLUMN IF NOT EXISTS prev_hash text,
  ADD COLUMN IF NOT EXISTS entry_hash text,
  ADD COLUMN IF NOT EXISTS calculation_inputs jsonb,
  ADD COLUMN IF NOT EXISTS adjustment_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS adjustment_reason text,
  ADD COLUMN IF NOT EXISTS adjusted_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES users(id);

CREATE TABLE IF NOT EXISTS billing_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  provider text NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS equity_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  account_id uuid REFERENCES exchange_accounts(id) NOT NULL,
  kind text CHECK (kind IN ('deposit', 'withdrawal')) NOT NULL,
  amount numeric CHECK (amount > 0) NOT NULL,
  currency text NOT NULL DEFAULT 'USD'
);
CREATE INDEX IF NOT EXISTS equity_flows_user_idx ON equity_flows (user_id, created_at);

CREATE TABLE IF NOT EXISTS rebate_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  fill_id uuid REFERENCES fills(id),
  venue text NOT NULL,
  attribution_id text NOT NULL,
  estimated_rebate_usd numeric NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rebate_attributions_user_idx ON rebate_attributions (user_id, created_at);

CREATE TABLE IF NOT EXISTS reconciliation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid REFERENCES exchange_accounts(id) NOT NULL,
  bot_id uuid REFERENCES bots(id),
  expected_balance numeric NOT NULL,
  actual_balance numeric NOT NULL,
  status text CHECK (status IN ('ok', 'mismatch')) NOT NULL,
  details jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS reconciliation_events_acc_idx ON reconciliation_events (account_id, created_at);

CREATE TABLE IF NOT EXISTS data_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  kind text CHECK (kind IN ('export', 'delete')) NOT NULL,
  status text NOT NULL DEFAULT 'completed'
);
