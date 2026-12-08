CREATE TABLE paper_runtime (
  bot_id uuid PRIMARY KEY REFERENCES bots(id),
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
