import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { removeVietnameseTones } from '@/lib/tiengViet';
import { sendTelegramMessage, tgEscape } from '@/lib/telegram';
import { requireRole } from '@/lib/session';
import { checkSerialItems, cleanSerial } from '@/lib/serial-check';
import { chunkArray, generateSearchCode } from '@/lib/codes';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // Danh sách phiếu → manager/admin.
    if (!(await requireRole("manager", "admin"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const idsParam = searchParams.get('ids'); // Lấy nhanh nhiều phiếu 1 lần (dùng cho In hàng loạt)
    const isAsc = searchParams.get('order') === 'asc';

    if (idsParam) {
      const ids = Array.from(
        new Set(
          idsParam
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      ).slice(0, 500);
      if (ids.length === 0) return NextResponse.json([]);

      const rows: any[] = [];
      for (const batch of chunkArray(ids, 150)) {
        const { data, error } = await supabaseAdmin
          .from('pbh_phieu_bao_hanh')
          .select('*')
          .in('id', batch);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        if (data) rows.push(...data);
      }

      if (isAsc) {
        rows.sort((a, b) => (a.so_phieu ?? 0) - (b.so_phieu ?? 0) || a.id - b.id);
      } else {
        // Giữ nguyên thứ tự ids truyền vào
        const idxMap = new Map(ids.map((id, idx) => [id, idx]));
        rows.sort((a, b) => (idxMap.get(a.id) ?? 0) - (idxMap.get(b.id) ?? 0));
      }
      return NextResponse.json(rows);
    }

    const status = searchParams.get('status'); // 'cho_duyet' | 'cho_in' | 'da_in' | 'huy'
    const excludeStatus = searchParams.get('exclude_status'); // vd: 'huy' (cho In theo khoảng)
    const query = searchParams.get('q'); // Search by serial (kể cả phiếu nhiều máy), customer name, so_phieu
    const startSoPhieu = searchParams.get('start_so_phieu');
    const endSoPhieu = searchParams.get('end_so_phieu');
    const paged = searchParams.get('paged') === '1';
    const limitParam = searchParams.get('limit');

    let dbQuery = supabaseAdmin
      .from('pbh_phieu_bao_hanh')
      .select('*', paged ? { count: 'exact' } : undefined);

    if (status) {
      dbQuery = dbQuery.eq('trang_thai', status);
    }

    if (excludeStatus) {
      dbQuery = dbQuery.neq('trang_thai', excludeStatus);
    }

    if (startSoPhieu && endSoPhieu) {
      const a = Number(startSoPhieu);
      const b = Number(endSoPhieu);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        dbQuery = dbQuery.not('so_phieu', 'is', null).gte('so_phieu', lo).lte('so_phieu', hi);
      }
    }

    if (query) {
      // Loại các ký tự có ý nghĩa trong bộ lọc PostgREST (.or) và ký tự đại diện
      // ilike để tránh chèn thêm điều kiện lọc. Giới hạn độ dài cho an toàn.
      const safe = query.trim().slice(0, 100).replace(/[,()%*\\]/g, '');
      if (safe) {
        const parts = [`serial.ilike.%${safe}%`, `ten_khach_hang.ilike.%${safe}%`];
        if (/^\d+$/.test(safe)) parts.push(`so_phieu.eq.${safe}`); // tìm theo số phiếu (khớp đúng)

        // Tìm thêm trong bảng serial con (phiếu nhiều máy)
        const serialSafe = cleanSerial(safe);
        if (serialSafe.length >= 2) {
          try {
            const { data: childMatches } = await supabaseAdmin
              .from('pbh_phieu_serial')
              .select('phieu_id')
              .ilike('serial', `%${serialSafe}%`)
              .limit(100);
            const matchIds = Array.from(new Set((childMatches || []).map((c: any) => Number(c.phieu_id)).filter(Boolean)));
            if (matchIds.length > 0) {
              parts.push(`id.in.(${matchIds.join(',')})`);
            }
          } catch {
            /* bảng serial con chưa migrate -> bỏ qua */
          }
        }

        dbQuery = dbQuery.or(parts.join(','));
      }
    }

    // Sắp xếp ổn định: theo so_phieu trước (đẩy null xuống cuối), sau đó theo id (phục vụ tab cho_duyet có so_phieu = null)
    dbQuery = dbQuery
      .order('so_phieu', { ascending: isAsc, nullsFirst: false })
      .order('id', { ascending: isAsc });

    if (paged) {
      const page = Math.max(1, Math.floor(Number(searchParams.get('page') || 1)) || 1);
      const pageSize = Math.min(200, Math.max(1, Math.floor(Number(searchParams.get('pageSize') || 100)) || 100));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const { data, error, count } = await dbQuery.range(from, to);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ items: data || [], total: count ?? (data?.length || 0), page, pageSize });
    }

    if (limitParam) {
      const lim = Math.min(1000, Math.max(1, Math.floor(Number(limitParam)) || 1));
      dbQuery = dbQuery.limit(lim);
    }

    const { data, error } = await dbQuery;

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    // Đăng ký phiếu: phải đăng nhập (guest/manager/admin). Người đăng ký lấy từ phiên
    // (không tin giá trị client gửi lên) để đảm bảo truy vết đúng người.
    const session = await requireRole("guest", "manager", "admin");
    if (!session) {
      return NextResponse.json({ error: "Vui lòng đăng nhập để đăng ký phiếu" }, { status: 401 });
    }

    const body = await request.json();
    const {
      ngay_mua,
      ten_khach_hang,
      dia_chi,
      model_name,
      loai_san_pham,
      hang_sx,
      serial,
      cau_hinh,
      dia_diem_bao_hanh,
      so_ban_chup,
      so_thang,
      serials, // mảng serial khi phiếu áp cho NHIỀU máy cùng model
      khach_hang_id, // can be passed if selected from lookup
    } = body;

    // Người đăng ký = tên tài khoản đang đăng nhập (truy vết chính xác)
    const nguoi_dang_ky = session.full_name;

    if (!ten_khach_hang || !dia_chi || !model_name) {
      return NextResponse.json({ error: "Thiếu thông tin bắt buộc (Khách hàng, Địa chỉ, Model)" }, { status: 400 });
    }

    // Danh sách serial (nhiều máy): làm sạch + loại trùng trong chính danh sách
    const rawSerialList: string[] = Array.isArray(serials)
      ? Array.from(new Set(serials.map(cleanSerial).filter(Boolean)))
      : [];
    if (rawSerialList.length > 500) {
      return NextResponse.json({ error: "Tối đa 500 serial mỗi phiếu." }, { status: 400 });
    }
    const isMulti = rawSerialList.length > 0;
    // Serial đơn (chỉ khi 1 máy). Nhiều máy -> để null, serial nằm ở bảng con.
    const cleanedSerialRaw = isMulti ? null : serial ? cleanSerial(serial) : null;

    // --- CHẶN SERIAL TRÙNG (theo Hãng + Serial, bỏ qua phiếu huỷ) ---
    let serialList = rawSerialList;
    let cleanedSerial = cleanedSerialRaw;
    if (isMulti) {
      const results = await checkSerialItems(rawSerialList.map((s) => ({ hang_sx: hang_sx || "", serial: s })));
      serialList = rawSerialList.filter((_, i) => !results[i].duplicate);
      if (serialList.length === 0) {
        return NextResponse.json(
          { error: "Tất cả serial trong danh sách đều đã tồn tại trong hệ thống. Không có máy mới để tạo phiếu.", duplicate: true },
          { status: 409 }
        );
      }
    } else if (cleanedSerialRaw) {
      const [res] = await checkSerialItems([{ hang_sx: hang_sx || "", serial: cleanedSerialRaw }]);
      if (res.duplicate) {
        return NextResponse.json(
          {
            error: `Serial ${cleanedSerialRaw} đã có phiếu${res.so_phieu ? ` #${res.so_phieu}` : ""} trong hệ thống. Không thể tạo phiếu trùng.`,
            duplicate: true,
          },
          { status: 409 }
        );
      }
    }
    const so_may = isMulti ? serialList.length : 1;

    let finalCustomerId = khach_hang_id;
    const normalizedName = removeVietnameseTones(ten_khach_hang);

    // 1. Handle Customer Reference & Address update
    if (finalCustomerId) {
      // If customer selected, check and update address if it changed
      const { data: currentCust } = await supabaseAdmin
        .from('pbh_khach_hang')
        .select('dia_chi')
        .eq('id', finalCustomerId)
        .single();

      if (currentCust && currentCust.dia_chi !== dia_chi) {
        await supabaseAdmin
          .from('pbh_khach_hang')
          .update({ dia_chi: dia_chi })
          .eq('id', finalCustomerId);
      }
    } else {
      // Check if client with this name already exists (case insensitive match on normalized names)
      const { data: existingCusts } = await supabaseAdmin
        .from('pbh_khach_hang')
        .select('id, dia_chi')
        .eq('ten_chuan_hoa', normalizedName)
        .limit(1);

      if (existingCusts && existingCusts.length > 0) {
        finalCustomerId = existingCusts[0].id;
        // KHÔNG đè địa chỉ khách cũ khi chỉ khớp theo tên chuẩn hoá (hai đơn vị khác nhau
        // cùng tên rút gọn có thể đè địa chỉ của nhau). Chỉ điền khi khách cũ đang trống địa chỉ.
        // (Phiếu vẫn lưu dia_chi nhập vào -> phôi in luôn đúng dù không cập nhật khách.)
        if (!existingCusts[0].dia_chi && dia_chi) {
          await supabaseAdmin
            .from('pbh_khach_hang')
            .update({ dia_chi: dia_chi })
            .eq('id', finalCustomerId);
        }
      } else {
        // Create new customer
        const { data: newCust, error: custErr } = await supabaseAdmin
          .from('pbh_khach_hang')
          .insert({
            ten_khach_hang: ten_khach_hang.trim(),
            ten_chuan_hoa: normalizedName,
            dia_chi: dia_chi.trim()
          })
          .select('id')
          .single();

        if (!custErr && newCust) {
          finalCustomerId = newCust.id;
        }
      }
    }

    // 2. Tự thu nạp model nếu chưa có trong danh sách (không chặn nhân viên).
    //    Guest/manager tạo -> đánh dấu NHÁP để admin chuẩn hoá; admin tạo -> chuẩn luôn.
    try {
      const { data: existModel } = await supabaseAdmin
        .from('pbh_models')
        .select('id')
        .eq('model_name', String(model_name).trim())
        .maybeSingle();
      if (!existModel) {
        const modelRow: any = {
          model_name: String(model_name).trim(),
          hang_sx: String(hang_sx || '').trim() || 'Chưa rõ',
          loai_san_pham: String(loai_san_pham || '').trim() || 'Máy photocopy',
          cau_hinh: String(cau_hinh || '').trim() || 'Chưa rõ',
          so_ban_chup_mac_dinh: Number(so_ban_chup) > 0 ? Math.floor(Number(so_ban_chup)) : 0,
          so_thang_mac_dinh: Number(so_thang) > 0 ? Math.floor(Number(so_thang)) : 12,
          is_draft: session.role !== 'admin',
        };
        const { error: mErr } = await supabaseAdmin.from('pbh_models').insert(modelRow);
        if (mErr && /is_draft/.test(mErr.message || '')) {
          const { is_draft: _d, ...noDraft } = modelRow;
          await supabaseAdmin.from('pbh_models').insert(noDraft);
        }
      }
    } catch {
      /* không để việc thu nạp model làm hỏng tạo phiếu */
    }

    // 3. Generate random lookup code
    const lookupCode = generateSearchCode();

    // 4. Create Ticket
    const ticketData: any = {
      khach_hang_id: finalCustomerId || null,
      ten_khach_hang: ten_khach_hang.trim(),
      dia_chi: dia_chi.trim(),
      model_name,
      loai_san_pham,
      hang_sx,
      serial: cleanedSerial,
      cau_hinh,
      dia_diem_bao_hanh,
      so_ban_chup: Number(so_ban_chup),
      so_thang: Number(so_thang),
      so_may,
      nguoi_dang_ky: String(nguoi_dang_ky).trim(),
      ma_tra_cuu: lookupCode,
      // Guest đăng ký -> CHỜ DUYỆT; manager/admin tự tạo -> vào thẳng CHỜ IN
      trang_thai: session.role === 'guest' ? 'cho_duyet' : 'cho_in',
    };

    if (ngay_mua) {
      ticketData.ngay_mua = ngay_mua;
    }

    let { data: newTicket, error: ticketErr } = await supabaseAdmin
      .from('pbh_phieu_bao_hanh')
      .insert(ticketData)
      .select('id, so_phieu')
      .single();

    // Phòng thủ: cột chưa migrate (nguoi_dang_ky mig 003 / so_may mig 007) -> bỏ ĐÚNG
    // cột lỗi rồi thử lại (từng cột một, tránh mất nhầm cột khác).
    let attempt: any = ticketData;
    for (let i = 0; i < 3 && ticketErr; i++) {
      const m = ticketErr.message || "";
      if (/so_may/.test(m) && "so_may" in attempt) {
        const { so_may: _s, ...rest } = attempt;
        attempt = rest;
      } else if (/nguoi_dang_ky/.test(m) && "nguoi_dang_ky" in attempt) {
        const { nguoi_dang_ky: _n, ...rest } = attempt;
        attempt = rest;
      } else break;
      ({ data: newTicket, error: ticketErr } = await supabaseAdmin
        .from("pbh_phieu_bao_hanh")
        .insert(attempt)
        .select("id, so_phieu")
        .single());
    }

    if (ticketErr || !newTicket) {
      console.error("Error creating ticket:", ticketErr);
      return NextResponse.json({ error: ticketErr?.message || "Không tạo được phiếu" }, { status: 500 });
    }

    // Cấp SỐ PHIẾU: chỉ khi phiếu vào thẳng 'cho_in' (manager/admin tạo). Guest -> 'cho_duyet'
    // để TRỐNG, số sẽ cấp khi được duyệt (tránh chiếm số nếu bị từ chối).
    // DB đã chạy migration 008: so_phieu = null -> gọi RPC cấp số. DB CHƯA migrate: default
    // nextval đã gán sẵn số, so_phieu != null -> bỏ qua RPC (giữ nguyên hành vi cũ).
    let soPhieu: number | null = newTicket.so_phieu ?? null;
    if (soPhieu == null && ticketData.trang_thai === "cho_in") {
      try {
        const { data: assigned } = await supabaseAdmin.rpc("pbh_assign_so_phieu", { p_id: newTicket.id });
        if (assigned != null) soPhieu = Number(assigned);
      } catch {
        /* RPC chưa có (migration 008 chưa chạy) -> để trống, không chặn tạo phiếu */
      }
    }

    // Ghi danh sách serial (nhiều máy) vào bảng con
    if (isMulti) {
      try {
        await supabaseAdmin
          .from('pbh_phieu_serial')
          .insert(serialList.map((s) => ({ phieu_id: newTicket!.id, serial: s })));
      } catch {
        /* bảng chưa migrate -> bỏ qua, không hỏng việc tạo phiếu */
      }
    }

    // 4. Send Telegram Notification
    const choDuyet = ticketData.trang_thai === 'cho_duyet';
    const serialText = isMulti
      ? `(${so_may} máy — theo danh sách)`
      : cleanedSerial ? `(S/N: ${tgEscape(cleanedSerial)})` : '(Chưa có Serial)';
    const tgMessage = `${choDuyet ? '🕵️ <b>YÊU CẦU CẤP PHIẾU — CHỜ DUYỆT</b>' : '📝 <b>PHIẾU BẢO HÀNH MỚI (chờ in)</b>'}\n` +
      `-----------------------------------------\n` +
      `• <b>Số phiếu:</b> ${soPhieu != null ? `#${soPhieu}` : '(cấp khi duyệt)'}\n` +
      `• <b>Người đăng ký:</b> ${tgEscape(String(nguoi_dang_ky).trim())}\n` +
      `• <b>Khách hàng:</b> ${tgEscape(ten_khach_hang.trim())}\n` +
      `• <b>Địa chỉ:</b> ${tgEscape(dia_chi.trim())}\n` +
      `• <b>Model:</b> ${tgEscape(model_name)} ${serialText}\n` +
      `• <b>Bảo hành:</b> ${Number(so_ban_chup).toLocaleString('vi-VN')} bản / ${so_thang} tháng\n` +
      `• <b>Địa điểm:</b> ${tgEscape(dia_diem_bao_hanh)}\n\n` +
      `${choDuyet ? '⏳ <i>Cần duyệt trong mục Duyệt &amp; In trước khi in.</i>' : '🔗 <i>Xem và in phiếu tại Duyệt &amp; In.</i>'}`;

    await sendTelegramMessage(tgMessage);

    return NextResponse.json({
      success: true,
      id: newTicket.id,
      so_phieu: soPhieu,
      trang_thai: ticketData.trang_thai,
      ma_tra_cuu: lookupCode
    });
  } catch (err: any) {
    console.error("Unexpected error creating ticket:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
