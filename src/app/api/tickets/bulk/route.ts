import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { removeVietnameseTones } from "@/lib/tiengViet";
import { sendTelegramToNotifyTargets, tgEscape } from "@/lib/telegram";
import { requireRole } from "@/lib/session";
import { checkSerialItems } from "@/lib/serial-check";
import { chunkArray, generateSearchCode } from "@/lib/codes";

// Tạo NHIỀU phiếu 1 lần cho 1 khách (dự án nhiều máy).
// body: { shared: {ten_khach_hang, dia_chi, ngay_mua?, dia_diem_bao_hanh?, khach_hang_id?}, machines: [{model_name, serial?, so_ban_chup?, so_thang?}] }
export async function POST(request: NextRequest) {
  try {
    const session = await requireRole("guest", "manager", "admin");
    if (!session) return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });

    const body = await request.json();
    const shared = body?.shared || {};
    const machines: any[] = Array.isArray(body?.machines) ? body.machines : [];

    const ten_khach_hang = String(shared.ten_khach_hang || "").trim();
    const dia_chi = String(shared.dia_chi || "").trim();
    const dia_diem_bao_hanh = String(shared.dia_diem_bao_hanh || "Tại khách hàng").trim();
    const ngay_mua = shared.ngay_mua || null;

    if (!ten_khach_hang || !dia_chi) {
      return NextResponse.json({ error: "Thiếu Khách hàng hoặc Địa chỉ" }, { status: 400 });
    }
    if (machines.length === 0) {
      return NextResponse.json({ error: "Chưa có máy nào để tạo phiếu" }, { status: 400 });
    }
    if (machines.length > 500) {
      return NextResponse.json({ error: "Tối đa 500 máy mỗi lần tạo phiếu." }, { status: 400 });
    }

    // 1) Khách hàng: tái dùng theo tên chuẩn hoá, cập nhật địa chỉ (như tạo phiếu lẻ)
    let finalCustomerId = shared.khach_hang_id || null;
    const normalizedName = removeVietnameseTones(ten_khach_hang);
    if (finalCustomerId) {
      await supabaseAdmin.from("pbh_khach_hang").update({ dia_chi }).eq("id", finalCustomerId);
    } else {
      const { data: existing } = await supabaseAdmin
        .from("pbh_khach_hang")
        .select("id, dia_chi")
        .eq("ten_chuan_hoa", normalizedName)
        .limit(1);
      if (existing && existing.length > 0) {
        finalCustomerId = existing[0].id;
        // Không đè địa chỉ khách cũ khi chỉ khớp theo tên chuẩn hoá; chỉ điền khi đang trống.
        if (!existing[0].dia_chi && dia_chi) {
          await supabaseAdmin.from("pbh_khach_hang").update({ dia_chi }).eq("id", finalCustomerId);
        }
      } else {
        const { data: newCust } = await supabaseAdmin
          .from("pbh_khach_hang")
          .insert({ ten_khach_hang, ten_chuan_hoa: normalizedName, dia_chi })
          .select("id")
          .single();
        if (newCust) finalCustomerId = newCust.id;
      }
    }

    // 2) Nếu có truyền thông tin model mới (từ trang đăng ký lẻ chọn tách N phiếu rời),
    // tự thu nạp model mới vào danh mục trước để khớp được khi tạo lô.
    if (shared.new_model && shared.new_model.model_name) {
      const nm = shared.new_model;
      const nmName = String(nm.model_name || "").trim();
      if (nmName) {
        try {
          const { data: existModel } = await supabaseAdmin
            .from("pbh_models")
            .select("id")
            .eq("model_name", nmName)
            .maybeSingle();
          if (!existModel) {
            const modelRow: any = {
              model_name: nmName,
              hang_sx: String(nm.hang_sx || "").trim() || "Chưa rõ",
              loai_san_pham: String(nm.loai_san_pham || "").trim() || "Máy photocopy",
              cau_hinh: String(nm.cau_hinh || "").trim() || "Chưa rõ",
              so_ban_chup_mac_dinh: Number(nm.so_ban_chup) > 0 ? Math.floor(Number(nm.so_ban_chup)) : 0,
              so_thang_mac_dinh: Number(nm.so_thang) > 0 ? Math.floor(Number(nm.so_thang)) : 12,
              is_draft: session.role !== "admin",
            };
            const { error: mErr } = await supabaseAdmin.from("pbh_models").insert(modelRow);
            if (mErr && /is_draft/.test(mErr.message || "")) {
              const { is_draft: _d, ...noDraft } = modelRow;
              await supabaseAdmin.from("pbh_models").insert(noDraft);
            }
          }
        } catch {
          /* không để việc thu nạp model làm hỏng tạo phiếu */
        }
      }
    }

    // 2b) Nạp toàn bộ model để khớp (model lạ -> bỏ qua + báo)
    const { data: allModels } = await supabaseAdmin.from("pbh_models").select("*");
    const modelMap = new Map((allModels || []).map((m: any) => [m.model_name.toLowerCase(), m]));

    const trang_thai = session.role === "guest" ? "cho_duyet" : "cho_in";
    const rows: any[] = [];
    const skipped: string[] = [];

    for (const mc of machines) {
      const name = String(mc?.model_name || "").trim();
      if (!name) continue;
      const model = modelMap.get(name.toLowerCase());
      if (!model) {
        skipped.push(name);
        continue;
      }
      const serial = mc.serial ? String(mc.serial).replace(/[^a-zA-Z0-9]/g, "").toUpperCase() : null;
      const sbcRaw = mc.so_ban_chup;
      const stRaw = mc.so_thang;
      const so_ban_chup =
        sbcRaw === "" || sbcRaw == null
          ? model.so_ban_chup_mac_dinh
          : Number(sbcRaw) > 0
          ? Math.floor(Number(sbcRaw))
          : 0;
      const so_thang =
        stRaw === "" || stRaw == null ? model.so_thang_mac_dinh : Number(stRaw) > 0 ? Math.floor(Number(stRaw)) : 0;

      const row: any = {
        khach_hang_id: finalCustomerId || null,
        ten_khach_hang,
        dia_chi,
        model_name: model.model_name,
        loai_san_pham: model.loai_san_pham,
        hang_sx: model.hang_sx,
        cau_hinh: model.cau_hinh,
        serial,
        so_ban_chup,
        so_thang,
        dia_diem_bao_hanh,
        nguoi_dang_ky: session.full_name,
        ma_tra_cuu: generateSearchCode(),
        trang_thai,
      };
      if (ngay_mua) row.ngay_mua = ngay_mua;
      rows.push(row);
    }

    // --- CHẶN SERIAL TRÙNG (theo Hãng + Serial, bỏ qua phiếu huỷ). Dòng trùng -> loại, giữ phần còn lại ---
    const duplicates: string[] = [];
    if (rows.length) {
      const results = await checkSerialItems(rows.map((r) => ({ hang_sx: r.hang_sx, serial: r.serial })));
      const keep = rows.filter((_, i) => !results[i].duplicate);
      rows.forEach((r, i) => {
        if (results[i].duplicate && r.serial) {
          const so = results[i].so_phieu;
          const kh = results[i].ten_khach_hang;
          duplicates.push(`${r.serial}${so ? ` — phiếu #${so}` : ""}${kh ? ` (${kh})` : ""}`);
        }
      });
      rows.splice(0, rows.length, ...keep);
    }

    if (rows.length === 0) {
      return NextResponse.json(
        {
          created: [],
          skipped,
          duplicates,
          error: duplicates.length
            ? "Tất cả máy có serial đều đã tồn tại trong hệ thống. Không có máy mới để tạo phiếu."
            : "Không có máy hợp lệ. Các model lạ cần được thêm vào hệ thống trước.",
        },
        { status: 400 }
      );
    }

    // 3) Chèn N phiếu (phòng thủ nếu cột nguoi_dang_ky chưa migrate)
    let { data: created, error } = await supabaseAdmin
      .from("pbh_phieu_bao_hanh")
      .insert(rows)
      .select("id, so_phieu");
    if (error && /nguoi_dang_ky/.test(error.message || "")) {
      const noCol = rows.map(({ nguoi_dang_ky, ...r }) => r);
      ({ data: created, error } = await supabaseAdmin.from("pbh_phieu_bao_hanh").insert(noCol).select("id, so_phieu"));
    }
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // 3b) Cấp SỐ PHIẾU cho lô: chỉ khi vào thẳng 'cho_in' (manager/admin). Guest 'cho_duyet'
    // -> để trống, cấp khi duyệt. Cấp theo thứ tự id để số liên tiếp theo thứ tự tạo.
    let finalCreated = created || [];
    if (trang_thai === "cho_in" && finalCreated.length > 0) {
      try {
        const ids = finalCreated.map((c) => c.id);
        await supabaseAdmin.rpc("pbh_assign_so_phieu_missing", { p_ids: ids });
        // Đọc lại số phiếu vừa cấp để client nhận được số phiếu thực tế thay vì null
        const refreshed: { id: number; so_phieu: number | null }[] = [];
        for (const idBatch of chunkArray(ids, 150)) {
          const { data: rowsAfter } = await supabaseAdmin
            .from("pbh_phieu_bao_hanh")
            .select("id, so_phieu")
            .in("id", idBatch)
            .order("id", { ascending: true });
          if (rowsAfter) refreshed.push(...(rowsAfter as any));
        }
        if (refreshed.length === finalCreated.length) {
          refreshed.sort((a, b) => a.id - b.id);
          finalCreated = refreshed;
        }
      } catch {
        /* RPC chưa có (migration 008 chưa chạy) -> default nextval đã gán sẵn số */
      }
    }

    // Đã bỏ gửi Telegram khi đăng ký lô phiếu (chỉ báo Telegram khi xác nhận đã in).

    return NextResponse.json({ created: finalCreated, skipped, duplicates, trang_thai });
  } catch (err: any) {
    console.error("Bulk create error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// Cập nhật trạng thái HÀNG LOẠT (duyệt hàng loạt -> 'cho_in', đánh dấu đã in -> 'da_in', huỷ -> 'huy')
export async function PUT(request: NextRequest) {
  try {
    const session = await requireRole("manager", "admin");
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const rawIds: any[] = Array.isArray(body?.ids) ? body.ids : [];
    const ids = Array.from(new Set(rawIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)));
    const { trang_thai } = body;

    if (ids.length === 0) {
      return NextResponse.json({ error: "Không có phiếu nào được chọn" }, { status: 400 });
    }
    if (!['cho_in', 'da_in', 'huy'].includes(trang_thai)) {
      return NextResponse.json({ error: "Trạng thái không hợp lệ" }, { status: 400 });
    }

    // Nếu chuyển sang 'da_in', ghi nhận luôn nguoi_in (đồng nhất với PUT /api/tickets/[id])
    const updatePayload: Record<string, any> = { trang_thai };
    if (trang_thai === "da_in") updatePayload.nguoi_in = session.full_name;

    for (const idBatch of chunkArray(ids, 150)) {
      let { error: updateErr } = await supabaseAdmin
        .from("pbh_phieu_bao_hanh")
        .update(updatePayload)
        .in("id", idBatch);
      if (updateErr && /nguoi_in/.test(updateErr.message || "")) {
        ({ error: updateErr } = await supabaseAdmin
          .from("pbh_phieu_bao_hanh")
          .update({ trang_thai })
          .in("id", idBatch));
      }
      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }
    }

    // Cấp SỐ PHIẾU cho các phiếu chưa có số khi duyệt ('cho_in') hoặc đánh dấu 'da_in'
    // -> tránh phiếu đã duyệt/đã in bị trống số phiếu (so_phieu = null).
    if (trang_thai === "cho_in" || trang_thai === "da_in") {
      try {
        await supabaseAdmin.rpc("pbh_assign_so_phieu_missing", { p_ids: ids });
      } catch {
        /* RPC chưa có (migration 008 chưa chạy) */
      }
    }

    // Nếu chuyển sang 'da_in' và có chọn người nhận Telegram -> lấy thông tin lô SAU khi cấp số để gửi 1 tin duy nhất
    let telegram = { sent: 0, failed: [] as { label: string; error: string }[] };
    if (trang_thai === "da_in" && Array.isArray(body.notify_targets) && body.notify_targets.length > 0) {
      const nums: number[] = [];
      const customers = new Set<string>();
      const models = new Set<string>();
      for (const idBatch of chunkArray(ids, 150)) {
        const { data: rows } = await supabaseAdmin
          .from("pbh_phieu_bao_hanh")
          .select("so_phieu, ten_khach_hang, model_name")
          .in("id", idBatch);
        for (const r of rows || []) {
          if (r.so_phieu != null) nums.push(Number(r.so_phieu));
          if (r.ten_khach_hang) customers.add(String(r.ten_khach_hang).trim());
          if (r.model_name) models.add(String(r.model_name).trim());
        }
      }
      nums.sort((a, b) => a - b);

      let rangeText = "(chưa có số)";
      if (nums.length > 0) {
        const minSo = nums[0];
        const maxSo = nums[nums.length - 1];
        rangeText = minSo === maxSo ? `#${minSo}` : `từ #${minSo} đến #${maxSo}`;
      }

      const custArr = Array.from(customers);
      const custText =
        custArr.length === 1
          ? custArr[0]
          : custArr.length > 1
          ? `${custArr.slice(0, 3).join(", ")}${custArr.length > 3 ? ` (+${custArr.length - 3} khách khác)` : ""}`
          : "";
      const modelArr = Array.from(models);
      const modelText =
        modelArr.length === 1
          ? modelArr[0]
          : modelArr.length > 1
          ? `${modelArr.slice(0, 3).join(", ")}${modelArr.length > 3 ? ` (+${modelArr.length - 3} model khác)` : ""}`
          : "";
      const note = typeof body.notify_note === "string" ? body.notify_note.trim() : "";

      const tgMessage =
        `✅ <b>ĐÃ IN XONG HÀNG LOẠT</b>\n` +
        `-----------------------------------------\n` +
        `• <b>Số lượng:</b> ${ids.length} phiếu\n` +
        `• <b>Dải số:</b> ${rangeText}\n` +
        (custText ? `• <b>Khách hàng:</b> ${tgEscape(custText)}\n` : "") +
        (modelText ? `• <b>Model:</b> ${tgEscape(modelText)}\n` : "") +
        `• <b>Người in:</b> ${tgEscape(session.full_name)}` +
        (note ? `\n• <b>Ghi chú:</b> ${tgEscape(note)}` : "") +
        `\n\n<i>Các phiếu trên đã được in, ký và đóng dấu. Vui lòng qua nhận!</i>`;

      telegram = await sendTelegramToNotifyTargets(tgMessage, body.notify_targets);
    }

    return NextResponse.json({ success: true, count: ids.length, trang_thai, telegram });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
