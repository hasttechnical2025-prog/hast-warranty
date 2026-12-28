import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireRole } from "@/lib/session";
import { hasTelegramBotConfigured, hasTelegramGroupConfigured } from "@/lib/telegram";

export const dynamic = "force-dynamic";

// Danh sách người nhận thông báo Telegram (dùng cho popup Xác nhận đã in).
// Manager và Admin đều dùng được; không trả về chat_id thô ra client.
export async function GET() {
  const session = await requireRole("manager", "admin");
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const has_bot = hasTelegramBotConfigured();
  const has_group = hasTelegramGroupConfigured();

  let users: { id: number; full_name: string; role: string }[] = [];
  let missing_migration = false;

  try {
    const { data, error } = await supabaseAdmin
      .from("pbh_users")
      .select("id, full_name, role, telegram_chat_id")
      .eq("is_active", true)
      .order("full_name", { ascending: true });

    if (error) {
      if (/telegram_chat_id/.test(error.message || "")) {
        missing_migration = true;
      }
    } else if (Array.isArray(data)) {
      users = data
        .filter((u: any) => String(u.telegram_chat_id || "").trim() !== "")
        .map((u: any) => ({
          id: Number(u.id),
          full_name: String(u.full_name || ""),
          role: String(u.role || "guest"),
        }));
    }
  } catch {
    /* bỏ qua nếu bảng chưa sẵn sàng */
  }

  return NextResponse.json({
    has_bot,
    has_group,
    missing_migration,
    current_user_id: session.id,
    current_user_name: session.full_name,
    users,
  });
}
