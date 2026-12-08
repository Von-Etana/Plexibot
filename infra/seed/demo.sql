INSERT INTO users(id,email) VALUES ('00000000-0000-4000-8000-000000000001','demo@plexi.invalid') ON CONFLICT(id) DO NOTHING;
INSERT INTO exchange_accounts(id,user_id,venue,mode,label) VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','simulated','paper','Demo paper account') ON CONFLICT(id) DO NOTHING;
INSERT INTO candles SELECT 'simulated','BTC/USD','1m','2025-01-01'::timestamptz + n*interval '1 minute',100+n,102+n,99+n,101+n,10 FROM generate_series(0,59) n ON CONFLICT DO NOTHING;
INSERT INTO candles(venue,symbol,timeframe,time,open,high,low,close,volume) VALUES
  ('simulated','BTC/USD','1m','2025-01-01 01:00Z',171,172,170,171,10),
  ('simulated','BTC/USD','1m','2025-01-01 01:01Z',180,181,179,180,10),
  ('simulated','BTC/USD','1m','2025-01-01 01:02Z',182,183,181,182,10)
ON CONFLICT DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000003','donchian','Donchian breakout') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000006','trend','EMA trend following') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000007','grid','Capped grid / DCA') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000008','mean_reversion','Mean reversion') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000009','cezlsma','CEZLSMA (Chandelier + ZLSMA)') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000010','lrcutb','LRCUTB (LinReg + UT Bot)') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000011','bbrsi','BBRSI (Bollinger + RSI)') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000012','two_ma_aos','2MAAOS (Dual MA + Andean)') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000013','meme_momentum','Solana Meme Volume Breakout') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategies(id,slug,name) VALUES ('00000000-0000-4000-8000-000000000014','meme_sniper_pullback','Solana Meme Sniper Pullback') ON CONFLICT(id) DO NOTHING;
INSERT INTO strategy_configs(id,strategy_id,user_id,params,timeframe) VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','{"period":20,"atrPeriod":14,"atrMultiplier":2}'::jsonb,'1m') ON CONFLICT(id) DO NOTHING;
INSERT INTO bots(id,user_id,account_id,config_id,strategy_id,status) VALUES ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000003','running') ON CONFLICT(id) DO NOTHING;
