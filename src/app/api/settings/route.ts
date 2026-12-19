import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated } from "@/lib/auth";
import { requireRole } from "@/lib/session";
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Bản công khai: ẩn ảnh chữ ký scan & letterhead nội bộ (chỉ trả khi có ?full=1 và là manager/admin).
function toPublicSettings(s: AppSettings): AppSettings {
  return {
    ...s,
    letterhead_data_url: "",
    signature_data_url: "",
    signature_enabled: false,
  };
}

// GET: công khai cho Header & trang đăng ký. Truyền ?full=1 (yêu cầu manager/admin) để lấy thêm chữ ký & letterhead.
export async function GET(request: NextRequest) {
  try {
    const wantFull = request.nextUrl.searchParams.get("full") === "1";
    const canSeePrivate = wantFull && (await requireRole("manager", "admin")) !== null;

    const { data, error } = await supabaseAdmin
      .from("pbh_app_settings")
      .select("data")
      .eq("id", 1)
      .single();
    const merged = error ? DEFAULT_SETTINGS : mergeSettings(data?.data);
    return NextResponse.json(canSeePrivate ? merged : toPublicSettings(merged));
  } catch {
    return NextResponse.json(toPublicSettings(DEFAULT_SETTINGS));
  }
}

// POST: lưu cấu hình (chỉ admin).
export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const clean = mergeSettings(body);

    const { error } = await supabaseAdmin
      .from("pbh_app_settings")
      .upsert({ id: 1, data: clean, updated_at: new Date().toISOString() }, { onConflict: "id" });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: clean });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
