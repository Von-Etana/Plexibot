INSERT INTO users(id,email) VALUES ('00000000-0000-4000-8000-000000000001','demo@plexi.invalid') ON CONFLICT(id) DO NOTHING;
INSERT INTO exchange_accounts(id,user_id,venue,mode,label) VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','simulated','paper','Demo paper account') ON CONFLICT(id) DO NOTHING;
INSERT INTO candles SELECT 'simulated','BTC/USD','1m','2025-01-01'::timestamptz + n*interval '1 minute',100+n,102+n,99+n,101+n,10 FROM generate_series(0,59) n ON CONFLICT DO NOTHING;
