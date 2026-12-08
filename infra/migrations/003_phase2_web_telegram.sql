ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS google_sub text UNIQUE,
  ADD COLUMN IF NOT EXISTS totp_secret text,
  ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS risk_profile text CHECK (risk_profile IN ('conservative', 'balanced', 'aggressive')),
  ADD COLUMN IF NOT EXISTS disclosure_version text;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS rotated_from uuid REFERENCES sessions(id);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  kind text CHECK (kind IN ('email_verify', 'password_reset', 'telegram_link')) NOT NULL,
  token_hash text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_kind_idx ON auth_tokens (user_id, kind, created_at);

CREATE TABLE IF NOT EXISTS totp_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  code_hash text NOT NULL,
  used_at timestamptz,
  UNIQUE (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS user_risk_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  daily_loss_percent numeric NOT NULL DEFAULT 3 CHECK (daily_loss_percent > 0 AND daily_loss_percent <= 100),
  risk_percent numeric NOT NULL DEFAULT 1 CHECK (risk_percent > 0 AND risk_percent <= 100),
  max_open_trades integer NOT NULL DEFAULT 3 CHECK (max_open_trades > 0 AND max_open_trades <= 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trade_journal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) NOT NULL,
  position_id uuid REFERENCES positions(id) NOT NULL,
  note text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS trade_journal_notes_user_idx ON trade_journal_notes (user_id, created_at);

CREATE TABLE IF NOT EXISTS telegram_notification_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  trade_opened boolean NOT NULL DEFAULT true,
  trade_closed boolean NOT NULL DEFAULT true,
  partial_taken boolean NOT NULL DEFAULT true,
  sl_moved boolean NOT NULL DEFAULT true,
  daily_summary boolean NOT NULL DEFAULT true,
  drawdown_warning boolean NOT NULL DEFAULT true,
  kill_switch boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
