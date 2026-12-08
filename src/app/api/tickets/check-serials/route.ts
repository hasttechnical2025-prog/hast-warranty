import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireRole } from "@/lib/session";
import { checkSerialItems } from "@/lib/serial-check";

export const dynamic = "force-dynamic";

// Kiểm tra serial trùng cho giao diện (cảnh báo sớm trước khi gửi).
// body: { items: [{ model_name?, hang_sx?, serial }], exclude_phieu_id? }
// -> resolve hãng SX từ model_name (nguồn chuẩn), fallback hang_sx client gửi (model mới).
// Trả về { results: [{ duplicate, reason?, so_phieu? }] } theo đúng thứ tự items.
export async function POST(request: NextRequest) {
  try {
    const session = await requireRole("guest", "manager", "admin");
    if (!session) return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });

    const body = await request.json();
    const items: any[] = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) return NextResponse.json({ results: [] });
    if (items.length > 1000) return NextResponse.json({ error: "Tối đa 1000 dòng mỗi lần kiểm tra." }, { status: 400 });

    const excludePhieuId = body?.exclude_phieu_id != null ? Number(body.exclude_phieu_id) : undefined;

    // Map model_name -> hang_sx (nguồn chuẩn)
    const { data: allModels } = await supabaseAdmin.from("pbh_models").select("model_name, hang_sx");
    const modelMap = new Map((allModels || []).map((m: any) => [String(m.model_name).toLowerCase(), m.hang_sx]));

    const resolved = items.map((it) => ({
      hang_sx:
        (it?.model_name && modelMap.get(String(it.model_name).trim().toLowerCase())) ||
        it?.hang_sx ||
        "",
      serial: it?.serial ?? "",
    }));

    const results = await checkSerialItems(resolved, { excludePhieuId });
    return NextResponse.json({ results });
  } catch (err: any) {
    console.error("check-serials error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
