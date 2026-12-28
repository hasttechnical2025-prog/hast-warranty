-- Active: Supabase SQL Editor
-- Migration 010: Lưu Telegram Chat ID cho từng người dùng để gửi thông báo
-- khi phiếu bảo hành đã in xong theo chỉ định.
-- App vẫn chạy phòng thủ khi chưa chạy migration (bỏ qua cột này nếu thiếu).

ALTER TABLE pbh_users
    ADD COLUMN IF NOT EXISTS telegram_chat_id text;
