import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { sendTelegramToNotifyTargets, tgEscape } from '@/lib/telegram';
import { requireRole } from '@/lib/session';
import { checkSerialItems } from '@/lib/serial-check';

// Xoá hẳn 1 phiếu (chỉ admin). Serial đính kèm tự xoá theo (ON DELETE CASCADE).
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await requireRole("admin"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const { error } = await supabaseAdmin.from("pbh_phieu_bao_hanh").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireRole("manager", "admin");
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();

    // Get current ticket (kiểm tra tồn tại, check trùng serial + để thông báo Telegram)
    let { data: ticket, error: getErr } = await supabaseAdmin
      .from('pbh_phieu_bao_hanh')
      .select('so_phieu, ten_khach_hang, model_name, hang_sx, serial, trang_thai, so_may')
      .eq('id', id)
      .single();
    if (getErr && /so_may/.test(getErr.message || "")) {
      ({ data: ticket, error: getErr } = await supabaseAdmin
        .from('pbh_phieu_bao_hanh')
        .select('so_phieu, ten_khach_hang, model_name, hang_sx, serial, trang_thai')
        .eq('id', id)
        .single() as any);
    }

    if (getErr || !ticket) {
      return NextResponse.json({ error: "Không tìm thấy phiếu" }, { status: 404 });
    }

    // Gom các trường được phép cập nhật (chỉ lấy trường CÓ trong body).
    const update: Record<string, any> = {};

    const textFields = [
      'ten_khach_hang', 'dia_chi', 'model_name',
      'loai_san_pham', 'hang_sx', 'cau_hinh', 'dia_diem_bao_hanh', 'ngay_mua', 'nguoi_dang_ky',
    ] as const;
    for (const k of textFields) {
      if (body[k] !== undefined && body[k] !== null) {
        update[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
      }
    }

    const isMultiTicket = Number((ticket as any).so_may) > 1;
    // Không cho ghi đè serial đơn lên phiếu nhiều máy (serial nằm ở bảng pbh_phieu_serial)
    if (body.serial !== undefined && !isMultiTicket) {
      update.serial = body.serial ? String(body.serial).replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : null;
    }

    if (body.so_ban_chup !== undefined && body.so_ban_chup !== '') update.so_ban_chup = Number(body.so_ban_chup);
    if (body.so_thang !== undefined && body.so_thang !== '') update.so_thang = Number(body.so_thang);

    // Trạng thái (tùy chọn); nếu có phải hợp lệ.
    const trang_thai = body.trang_thai;
    if (trang_thai !== undefined) {
      if (!['cho_duyet', 'cho_in', 'da_in', 'huy'].includes(trang_thai)) {
        return NextResponse.json({ error: "Trạng thái không hợp lệ" }, { status: 400 });
      }
      update.trang_thai = trang_thai;
      // Đóng dấu "người in" khi chuyển sang đã in
      if (trang_thai === 'da_in') update.nguoi_in = session.full_name;
    }

    // CHẶN SERIAL TRÙNG khi sửa (serial đổi, hãng đổi, hoặc khôi phục từ phiếu huỷ),
    // loại trừ chính phiếu này và bỏ qua các phiếu đã huỷ.
    const nextStatus = update.trang_thai ?? ticket.trang_thai;
    const restoredFromCancel = ticket.trang_thai === 'huy' && nextStatus !== 'huy';
    const shouldCheckSerial =
      nextStatus !== 'huy' && ("serial" in update || "hang_sx" in update || restoredFromCancel);

    if (shouldCheckSerial) {
      const nextHang = (update.hang_sx ?? ticket.hang_sx) || "";
      if (isMultiTicket) {
        try {
          const { data: childSerials } = await supabaseAdmin
            .from("pbh_phieu_serial")
            .select("serial")
            .eq("phieu_id", Number(id));
          const list = (childSerials || []).map((c: any) => String(c.serial || "")).filter(Boolean);
          if (list.length > 0) {
            const results = await checkSerialItems(
              list.map((s) => ({ hang_sx: nextHang, serial: s })),
              { excludePhieuId: Number(id) }
            );
            const dupIdx = results.findIndex((r) => r.duplicate);
            if (dupIdx >= 0) {
              const r = results[dupIdx];
              return NextResponse.json(
                {
                  error: `Serial ${list[dupIdx]} đã có phiếu${r.so_phieu ? ` #${r.so_phieu}` : ""} khác trong hệ thống. Không thể lưu trùng.`,
                  duplicate: true,
                },
                { status: 409 }
              );
            }
          }
        } catch {
          /* bảng serial con chưa migrate */
        }
      } else {
        const nextSerial = "serial" in update ? update.serial : ticket.serial;
        if (nextSerial) {
          const [res] = await checkSerialItems([{ hang_sx: nextHang, serial: nextSerial }], {
            excludePhieuId: Number(id),
          });
          if (res.duplicate) {
            return NextResponse.json(
              {
                error: `Serial ${nextSerial} đã có phiếu${res.so_phieu ? ` #${res.so_phieu}` : ""} khác trong hệ thống. Không thể lưu trùng.`,
                duplicate: true,
              },
              { status: 409 }
            );
          }
        }
      }
    }

    // Chặn cập nhật rỗng các trường bắt buộc
    for (const req of ['ten_khach_hang', 'dia_chi', 'model_name'] as const) {
      if (req in update && !update[req]) {
        return NextResponse.json({ error: "Thiếu thông tin bắt buộc (Khách hàng, Địa chỉ, Model)" }, { status: 400 });
      }
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "Không có gì để cập nhật" }, { status: 400 });
    }

    // Sửa NỘI DUNG phiếu (khác trạng thái/người in tự đóng dấu) chỉ dành cho admin;
    // manager chỉ được đổi trạng thái (duyệt / đã in / huỷ).
    const hasContentChange = Object.keys(update).some((k) => k !== "trang_thai" && k !== "nguoi_in");
    if (hasContentChange && session.role !== "admin") {
      return NextResponse.json({ error: "Chỉ admin được sửa nội dung phiếu" }, { status: 403 });
    }

    let { error: updateErr } = await supabaseAdmin
      .from('pbh_phieu_bao_hanh')
      .update(update)
      .eq('id', id);

    // Phòng thủ: cột nguoi_dang_ky / nguoi_in chưa migrate -> cập nhật các trường còn lại
    if (updateErr && /(nguoi_dang_ky|nguoi_in)/.test(updateErr.message || "")) {
      const { nguoi_dang_ky: _o1, nguoi_in: _o2, ...rest } = update;
      if (Object.keys(rest).length > 0) {
        ({ error: updateErr } = await supabaseAdmin
          .from('pbh_phieu_bao_hanh')
          .update(rest)
          .eq('id', id));
      } else {
        updateErr = null;
      }
    }

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    // Khi DUYỆT ('cho_in') hoặc ĐÃ IN ('da_in') mà phiếu chưa có số -> CẤP SỐ PHIẾU tại đây.
    // (Trước migration 008 phiếu đã có số sẵn -> ticket.so_phieu != null -> bỏ qua.)
    let soPhieuMoi: number | null = ticket.so_phieu ?? null;
    if ((trang_thai === 'cho_in' || trang_thai === 'da_in') && soPhieuMoi == null) {
      try {
        const { data: assigned } = await supabaseAdmin.rpc('pbh_assign_so_phieu', { p_id: Number(id) });
        if (assigned != null) soPhieuMoi = Number(assigned);
      } catch {
        /* RPC chưa có (migration 008 chưa chạy) -> để trống, không chặn duyệt */
      }
    }

    // Gửi Telegram theo chỉ định khi xác nhận đã in (nếu người dùng có chọn người nhận / nhóm)
    let telegram = { sent: 0, failed: [] as { label: string; error: string }[] };
    if (trang_thai === 'da_in' && Array.isArray(body.notify_targets) && body.notify_targets.length > 0) {
      const finalSerial = "serial" in update ? update.serial : ticket.serial;
      const serialLine = isMultiTicket
        ? `${Number((ticket as any).so_may)} máy (theo phụ lục serial)`
        : finalSerial || "(không có)";
      const note = typeof body.notify_note === "string" ? body.notify_note.trim() : "";

      const tgMessage =
        `✅ <b>ĐÃ IN PHIẾU BẢO HÀNH</b>\n` +
        `-----------------------------------------\n` +
        `• <b>Số phiếu:</b> ${soPhieuMoi != null ? `#${soPhieuMoi}` : '(chưa có số)'}\n` +
        `• <b>Khách hàng:</b> ${tgEscape(update.ten_khach_hang ?? ticket.ten_khach_hang)}\n` +
        `• <b>Model:</b> ${tgEscape(update.model_name ?? ticket.model_name)}\n` +
        `• <b>Serial:</b> ${tgEscape(serialLine)}\n` +
        `• <b>Người in:</b> ${tgEscape(session.full_name)}` +
        (note ? `\n• <b>Ghi chú:</b> ${tgEscape(note)}` : "") +
        `\n\n<i>Phiếu đã được in, ký và đóng dấu. Vui lòng qua nhận!</i>`;

      telegram = await sendTelegramToNotifyTargets(tgMessage, body.notify_targets);
    }

    return NextResponse.json({ success: true, trang_thai, so_phieu: soPhieuMoi, telegram });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Bản ghi đầy đủ (địa chỉ, mã tra cứu...) → manager/admin. Khách tra cứu qua /api/lookup.
    if (!(await requireRole("manager", "admin"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { data: ticket, error } = await supabaseAdmin
      .from('pbh_phieu_bao_hanh')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !ticket) {
      return NextResponse.json({ error: error?.message || 'Not found' }, { status: 404 });
    }
    return NextResponse.json(ticket);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
