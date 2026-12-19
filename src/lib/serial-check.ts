import { supabaseAdmin } from "@/lib/supabase";
import { chunkArray } from "@/lib/codes";

// ===== Kiểm tra serial trùng (dùng chung cho mọi kênh tạo/sửa phiếu) =====
// Quy tắc đã chốt:
// - "Trùng" = cùng HÃNG SX + cùng SERIAL (serial đã chuẩn hoá: bỏ ký tự đặc biệt, IN HOA).
// - Soi trên CẢ 2 bảng: phiếu 1 máy (pbh_phieu_bao_hanh.serial) và phiếu nhiều máy
//   (pbh_phieu_serial.serial, join sang phiếu cha để lấy hãng + trạng thái).
// - BỎ QUA phiếu đã huỷ (trang_thai = 'huy').
// - Serial trống -> không tính là trùng.
// - excludePhieuId: bỏ qua chính phiếu đang sửa.

export function cleanSerial(s: any): string {
  return String(s || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

function hangKey(h: any): string {
  return String(h || "").trim().toLowerCase();
}

export function pairKey(hang: any, serial: any): string {
  return `${hangKey(hang)}||${cleanSerial(serial)}`;
}

export interface DupInfo {
  so_phieu: number | null;
  ten_khach_hang: string | null;
}

// Tìm các cặp (hãng + serial) đã tồn tại trong hệ thống.
// Trả về Map: pairKey -> { so_phieu } (lấy phiếu đầu tiên tìm thấy).
export async function findExistingSerialPairs(
  pairs: { hang_sx: string; serial: string }[],
  opts: { excludePhieuId?: number } = {}
): Promise<Map<string, DupInfo>> {
  const result = new Map<string, DupInfo>();
  const serials = Array.from(new Set(pairs.map((p) => cleanSerial(p.serial)).filter(Boolean)));
  if (serials.length === 0) return result;

  // 1) Bảng phiếu chính (serial đơn) — chia chunk tránh 414 URI Too Long với PostgREST .in()
  for (const batch of chunkArray(serials, 150)) {
    let mainQ = supabaseAdmin
      .from("pbh_phieu_bao_hanh")
      .select("id, so_phieu, serial, hang_sx, trang_thai, ten_khach_hang")
      .in("serial", batch)
      .neq("trang_thai", "huy");
    if (opts.excludePhieuId != null) mainQ = mainQ.neq("id", opts.excludePhieuId);
    const { data: mainRows } = await mainQ;
    for (const r of mainRows || []) {
      const k = pairKey(r.hang_sx, r.serial);
      if (!result.has(k)) result.set(k, { so_phieu: r.so_phieu ?? null, ten_khach_hang: r.ten_khach_hang ?? null });
    }
  }

  // 2) Bảng serial con (phiếu nhiều máy) -> join sang phiếu cha để lấy hãng + trạng thái
  try {
    const childList: { serial: string; phieu_id: number }[] = [];
    for (const batch of chunkArray(serials, 150)) {
      const { data: childRows } = await supabaseAdmin
        .from("pbh_phieu_serial")
        .select("serial, phieu_id")
        .in("serial", batch);
      if (childRows && childRows.length > 0) {
        childList.push(...(childRows as { serial: string; phieu_id: number }[]));
      }
    }
    if (childList.length > 0) {
      const phieuIds = Array.from(new Set(childList.map((c) => c.phieu_id)));
      const parentMap = new Map<number, any>();
      for (const idBatch of chunkArray(phieuIds, 150)) {
        let parentQ = supabaseAdmin
          .from("pbh_phieu_bao_hanh")
          .select("id, so_phieu, hang_sx, trang_thai, ten_khach_hang")
          .in("id", idBatch)
          .neq("trang_thai", "huy");
        if (opts.excludePhieuId != null) parentQ = parentQ.neq("id", opts.excludePhieuId);
        const { data: parents } = await parentQ;
        for (const p of parents || []) parentMap.set(p.id, p);
      }
      for (const c of childList) {
        const p: any = parentMap.get(c.phieu_id);
        if (!p) continue; // phiếu đã huỷ / chính nó -> bỏ qua
        const k = pairKey(p.hang_sx, c.serial);
        if (!result.has(k)) result.set(k, { so_phieu: p.so_phieu ?? null, ten_khach_hang: p.ten_khach_hang ?? null });
      }
    }
  } catch {
    /* bảng serial con chưa migrate -> bỏ qua, vẫn chặn theo bảng chính */
  }

  return result;
}

export interface SerialCheckResult {
  duplicate: boolean;
  reason?: "db" | "batch"; // trùng dữ liệu đã có, hoặc trùng ngay trong lô gửi lên
  so_phieu?: number | null;
  ten_khach_hang?: string | null; // khách của phiếu đã tồn tại (khi reason = 'db')
}

// Kiểm tra 1 danh sách item theo từng index: trùng DB (reason 'db') hoặc trùng nội bộ lô (reason 'batch').
// Lần xuất hiện đầu tiên của 1 (hãng+serial) trong lô được giữ; các lần sau coi là trùng.
export async function checkSerialItems(
  items: { hang_sx: string; serial: string }[],
  opts: { excludePhieuId?: number } = {}
): Promise<SerialCheckResult[]> {
  const existing = await findExistingSerialPairs(items, opts);
  const seen = new Set<string>();
  return items.map((it) => {
    const serial = cleanSerial(it.serial);
    if (!serial) return { duplicate: false };
    const k = pairKey(it.hang_sx, serial);
    const hit = existing.get(k);
    if (hit) return { duplicate: true, reason: "db", so_phieu: hit.so_phieu, ten_khach_hang: hit.ten_khach_hang };
    if (seen.has(k)) return { duplicate: true, reason: "batch" };
    seen.add(k);
    return { duplicate: false };
  });
}
