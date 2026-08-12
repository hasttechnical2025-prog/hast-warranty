-- 008: Cấp SỐ PHIẾU khi DUYỆT (không cấp lúc còn "chờ duyệt") -> tránh thủng số phiếu.
--
-- Vấn đề cũ: so_phieu có DEFAULT nextval('pbh_so_phieu_seq') nên số được cấp NGAY lúc
-- INSERT, tức khi guest vừa gửi đề xuất (trang_thai='cho_duyet'). Sequence Postgres KHÔNG
-- hoàn số -> đề xuất bị từ chối/xoá vẫn "ăn" mất 1 số phiếu, gây nhảy cóc dãy số.
--
-- Sau migration: so_phieu cho phép NULL, KHÔNG còn default. Số chỉ được cấp khi phiếu vào
-- 'cho_in' (được duyệt, hoặc manager/admin tạo thẳng). Phiếu 'cho_duyet' và phiếu bị từ chối
-- khi chưa duyệt sẽ KHÔNG chiếm số. Import dữ liệu cũ vẫn set so_phieu tường minh -> không đụng.

ALTER TABLE pbh_phieu_bao_hanh ALTER COLUMN so_phieu DROP DEFAULT;
ALTER TABLE pbh_phieu_bao_hanh ALTER COLUMN so_phieu DROP NOT NULL;
-- Ràng buộc UNIQUE giữ nguyên: Postgres cho phép NHIỀU dòng NULL trong cột UNIQUE.

-- Cấp số cho 1 phiếu nếu CHƯA có (idempotent -> bấm Duyệt 2 lần không tạo 2 số).
CREATE OR REPLACE FUNCTION pbh_assign_so_phieu(p_id bigint)
RETURNS integer AS $$
DECLARE
  v_so integer;
BEGIN
  SELECT so_phieu INTO v_so FROM pbh_phieu_bao_hanh WHERE id = p_id FOR UPDATE;
  IF v_so IS NOT NULL THEN
    RETURN v_so;               -- đã có số -> trả lại đúng số đó
  END IF;
  v_so := nextval('pbh_so_phieu_seq');
  UPDATE pbh_phieu_bao_hanh SET so_phieu = v_so WHERE id = p_id;
  RETURN v_so;
END;
$$ LANGUAGE plpgsql;

-- Cấp số cho NHIỀU phiếu (tạo hàng loạt) theo thứ tự id, chỉ phiếu chưa có số ->
-- các phiếu cùng lô nhận số liên tiếp theo thứ tự tạo.
CREATE OR REPLACE FUNCTION pbh_assign_so_phieu_missing(p_ids bigint[])
RETURNS void AS $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT id FROM pbh_phieu_bao_hanh
    WHERE id = ANY(p_ids) AND so_phieu IS NULL
    ORDER BY id
    FOR UPDATE
  LOOP
    UPDATE pbh_phieu_bao_hanh SET so_phieu = nextval('pbh_so_phieu_seq') WHERE id = r.id;
  END LOOP;
END;
$$ LANGUAGE plpgsql;
