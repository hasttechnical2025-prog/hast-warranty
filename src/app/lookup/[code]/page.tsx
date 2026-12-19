import React from "react";
import { notFound } from "next/navigation";
import { ShieldAlert, Calendar, Hash, FileText, CheckCircle2, AlertTriangle, Ban } from "lucide-react";
import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase";
import { mergeSettings, DEFAULT_SETTINGS } from "@/lib/settings";

export const dynamic = "force-dynamic";

interface PublicTicket {
  id: number;
  so_phieu: number | null;
  ten_khach_hang: string;
  model_name: string;
  hang_sx: string;
  serial: string | null;
  so_ban_chup: number;
  so_thang: number;
  ngay_mua: string;
  dia_diem_bao_hanh: string;
  cau_hinh: string;
  trang_thai: string;
  so_may?: number;
}

// Cộng tháng an toàn theo lịch (không bị nhảy tháng ở ngày 29/30/31, VD: 31/01 + 1 tháng -> 28/02).
function addMonthsIso(isoDate: string, months: number): string {
  const parts = (isoDate || "").slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
  const [y, m, d] = parts;
  const totalMonths = (m - 1) + months;
  const targetYear = y + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12; // 0..11
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

function formatIsoVi(isoDate: string): string {
  const parts = (isoDate || "").slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : "—";
}

function todayVietnamIso(): string {
  // Định dạng sv-SE trả trực tiếp YYYY-MM-DD theo múi giờ Việt Nam (tránh lệch ngày khi server chạy UTC).
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
}

export default async function LookupWarrantyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;

  // 1. Kiểm tra cấu hình xem có cho phép tra cứu không
  let settings = DEFAULT_SETTINGS;
  try {
    const { data: settingsData } = await supabaseAdmin
      .from("pbh_app_settings")
      .select("data")
      .eq("id", 1)
      .single();

    if (settingsData?.data) {
      settings = mergeSettings(settingsData.data);
    }
  } catch {
    // Bỏ qua lỗi kết nối DB, dùng mặc định
  }

  // Yêu cầu: Nếu tắt chức năng tra cứu -> Trả về lỗi 404
  if (!settings.enable_lookup) {
    notFound();
  }

  // 2. Tra cứu thông tin phiếu trực tiếp trên Server
  let { data: ticket, error } = await supabaseAdmin
    .from("pbh_phieu_bao_hanh")
    .select("id, so_phieu, ten_khach_hang, model_name, hang_sx, serial, so_ban_chup, so_thang, ngay_mua, dia_diem_bao_hanh, cau_hinh, trang_thai, so_may")
    .eq("ma_tra_cuu", code)
    .maybeSingle() as { data: PublicTicket | null; error: any };

  if (error && /so_may/.test(error.message || "")) {
    ({ data: ticket, error } = await supabaseAdmin
      .from("pbh_phieu_bao_hanh")
      .select("id, so_phieu, ten_khach_hang, model_name, hang_sx, serial, so_ban_chup, so_thang, ngay_mua, dia_diem_bao_hanh, cau_hinh, trang_thai")
      .eq("ma_tra_cuu", code)
      .maybeSingle() as { data: PublicTicket | null; error: any });
  }

  // Không tồn tại hoặc phiếu đang chờ duyệt (chưa cấp hành)
  if (error || !ticket || ticket.trang_thai === "cho_duyet") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 bg-slate-50 gap-4 text-center">
        <div className="bg-red-100 p-4 rounded-full text-red-600">
          <ShieldAlert className="h-16 w-16" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">Không tìm thấy kết quả</h2>
          <p className="text-slate-500 mt-1 max-w-sm">Mã tra cứu không hợp lệ hoặc phiếu chưa được phát hành trên hệ thống.</p>
        </div>
        <Link href="/" className="px-4 py-2 bg-brand-600 text-white rounded font-semibold text-sm hover:bg-brand-700 transition">
          Trở về Trang chủ
        </Link>
      </div>
    );
  }

  // Đọc danh sách serial con nếu là phiếu nhiều máy
  const soMay = Number(ticket.so_may) > 1 ? Number(ticket.so_may) : 1;
  let multiSerials: string[] = [];
  if (soMay > 1) {
    try {
      const { data: sRows } = await supabaseAdmin
        .from("pbh_phieu_serial")
        .select("serial")
        .eq("phieu_id", ticket.id)
        .order("id", { ascending: true });
      multiSerials = (sRows || []).map((r: any) => String(r.serial || "")).filter(Boolean);
    } catch {
      /* bảng serial con chưa migrate */
    }
  }

  // 3. Tính toán ngày tháng và trạng thái
  const isCancelled = ticket.trang_thai === "huy";
  const soThang = Number(ticket.so_thang) || 0;
  const soBanChup = Number(ticket.so_ban_chup) || 0;
  const ngayMuaIso = (ticket.ngay_mua || "").slice(0, 10);
  const expIso = soThang > 0 ? addMonthsIso(ngayMuaIso, soThang) : "";
  const isExpired = !isCancelled && soThang > 0 && !!expIso && todayVietnamIso() > expIso;

  const maskCustomerName = (name: string) => {
    if (name.length <= 15) return name;
    return name.slice(0, 15) + "...";
  };

  const bannerCls = isCancelled ? "bg-slate-600" : isExpired ? "bg-red-600" : "bg-brand-600";

  return (
    <div className="max-w-md mx-auto px-4 py-12 w-full flex-1 flex flex-col justify-center">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Banner */}
        <div className={`p-6 text-white text-center flex flex-col items-center gap-2 ${bannerCls}`}>
          {isCancelled ? (
            <>
              <Ban className="h-12 w-12" />
              <h1 className="text-xl font-bold tracking-tight">PHIẾU BẢO HÀNH ĐÃ BỊ HỦY</h1>
            </>
          ) : isExpired ? (
            <>
              <AlertTriangle className="h-12 w-12" />
              <h1 className="text-xl font-bold tracking-tight">HẾT HẠN BẢO HÀNH</h1>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-12 w-12" />
              <h1 className="text-xl font-bold tracking-tight">MÁY TRONG THỜI HẠN BẢO HÀNH</h1>
            </>
          )}
          <p className="text-xs opacity-90">Hệ thống Tra cứu Bảo hành Siêu Thanh Hà Nội (HSTC)</p>
        </div>

        {/* Details List */}
        <div className="p-6 space-y-5 text-sm text-slate-600">
          <div className="flex justify-between items-center pb-3 border-b border-slate-100">
            <span className="font-medium text-slate-500">Số phiếu bảo hành:</span>
            <span className="font-bold text-slate-900">
              {ticket.so_phieu != null ? `#${ticket.so_phieu}` : "Chưa cấp số"}
            </span>
          </div>

          <div className="flex justify-between items-center pb-3 border-b border-slate-100">
            <span className="font-medium text-slate-500">Khách hàng:</span>
            <span className="font-semibold text-slate-900">{maskCustomerName(ticket.ten_khach_hang)}</span>
          </div>

          <div className="space-y-2 pb-3 border-b border-slate-100">
            <span className="font-medium text-slate-500 block">Sản phẩm &amp; Model:</span>
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 flex justify-between items-center gap-2">
              <div className="min-w-0">
                <span className="font-bold text-slate-900 block">{ticket.model_name}</span>
                <span className="text-xs text-slate-500">{ticket.hang_sx} - {ticket.cau_hinh}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1 text-slate-500 bg-white px-2 py-1 rounded border border-slate-200 text-xs font-mono">
                <Hash className="h-3 w-3" />
                {soMay > 1 ? `Theo DS (${soMay} máy)` : ticket.serial || "Không Serial"}
              </div>
            </div>
            {multiSerials.length > 0 && (
              <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50 p-2 text-[11px] font-mono text-slate-600">
                <div className="mb-1 font-sans text-[11px] font-medium text-slate-500">
                  Danh sách serial ({multiSerials.length} máy):
                </div>
                <div className="flex flex-wrap gap-1">
                  {multiSerials.map((s, idx) => (
                    <span key={idx} className="rounded bg-white px-1.5 py-0.5 border border-slate-200">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-between items-center pb-3 border-b border-slate-100">
            <span className="font-medium text-slate-500 flex items-center gap-1">
              <Calendar className="h-4 w-4 text-slate-400" />
              Ngày kích hoạt (Mua):
            </span>
            <span className="font-semibold text-slate-900">{formatIsoVi(ngayMuaIso)}</span>
          </div>

          <div className="flex justify-between items-center pb-3 border-b border-slate-100">
            <span className="font-medium text-slate-500 flex items-center gap-1">
              <Calendar className="h-4 w-4 text-slate-400" />
              Ngày hết hạn bảo hành:
            </span>
            {soThang > 0 ? (
              <span className={`font-bold ${isCancelled ? "text-slate-500 line-through" : isExpired ? "text-red-600" : "text-brand-600"}`}>
                {formatIsoVi(expIso)}
              </span>
            ) : (
              <span className="font-semibold text-brand-600">Theo hạn mức bản chụp</span>
            )}
          </div>

          <div className="space-y-1">
            <span className="font-medium text-slate-500 flex items-center gap-1">
              <FileText className="h-4 w-4 text-slate-400" />
              Điều kiện bảo hành đi kèm:
            </span>
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 text-xs leading-relaxed text-slate-600">
              {soBanChup > 0 && soThang > 0 ? (
                <>
                  Bảo hành <strong>{soBanChup.toLocaleString("vi-VN")}</strong> bản chụp/in hoặc <strong>{soThang}</strong> tháng tùy điều kiện nào đến trước.
                </>
              ) : soThang > 0 ? (
                <>
                  Bảo hành trong thời hạn <strong>{soThang}</strong> tháng.
                </>
              ) : soBanChup > 0 ? (
                <>
                  Bảo hành theo hạn mức <strong>{soBanChup.toLocaleString("vi-VN")}</strong> bản chụp/in.
                </>
              ) : (
                <>Theo quy định bảo hành của HSTC.</>
              )}
              <br />
              Địa điểm bảo hành: <strong>{ticket.dia_diem_bao_hanh}</strong>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
