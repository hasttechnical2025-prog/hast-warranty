-- Active: Supabase SQL Editor
-- Migration 009: Bật Row Level Security (RLS) trên toàn bộ bảng pbh_* để chặn
-- truy cập trực tiếp bằng anon key qua PostgREST (mọi truy vấn của app đi qua
-- server API dùng service_role).

ALTER TABLE IF EXISTS pbh_models          ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_khach_hang      ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_phieu_bao_hanh  ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_phieu_serial    ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_print_template  ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_app_settings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS pbh_users           ENABLE ROW LEVEL SECURITY;
