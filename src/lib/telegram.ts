import { supabaseAdmin } from "@/lib/supabase";

// Escape ký tự đặc biệt của HTML để không phá parse_mode:"HTML" của Telegram.
// BẮT BUỘC bọc mọi giá trị ĐỘNG (tên khách, địa chỉ, model, serial…) trước khi
// nhét vào chuỗi tin nhắn — nếu không, giá trị chứa &, <, > sẽ làm Telegram trả 400
// và notification bị bỏ im lặng.
export function tgEscape(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function hasTelegramBotConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

export function hasTelegramGroupConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_GROUP_CHAT_ID);
}

export async function sendTelegramMessage(
  text: string,
  chatId?: string
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const targetChatId = (chatId ?? process.env.TELEGRAM_GROUP_CHAT_ID ?? "").trim();

  if (!token || !targetChatId) {
    console.warn("Telegram configuration missing (TELEGRAM_BOT_TOKEN or chat_id). Message skipped.");
    return { ok: false, error: "Thiếu cấu hình Bot hoặc Chat ID" };
  }

  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: targetChatId,
        text,
        parse_mode: "HTML",
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Telegram API error:", errText);
      let desc = errText;
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.description) desc = parsed.description;
      } catch {
        /* giữ nguyên errText */
      }
      return { ok: false, error: desc };
    }

    return { ok: true };
  } catch (error: any) {
    console.error("Error sending Telegram message:", error);
    return { ok: false, error: error?.message || "Lỗi kết nối Telegram" };
  }
}

export interface TelegramSendSummary {
  sent: number;
  failed: { label: string; error: string }[];
}

// Chuẩn hoá danh sách người nhận từ client:
// - "group": gửi vào TELEGRAM_GROUP_CHAT_ID
// - "user:<id>": gửi tới telegram_chat_id của user đang hoạt động trong pbh_users
// Chỉ cho phép gửi tới các đích hợp lệ có trong cấu hình/DB (chống spam chat_id lạ).
export async function sendTelegramToNotifyTargets(
  text: string,
  rawTargets: unknown
): Promise<TelegramSendSummary> {
  if (!Array.isArray(rawTargets) || rawTargets.length === 0) {
    return { sent: 0, failed: [] };
  }

  const normalized = Array.from(new Set(rawTargets.map((t) => String(t ?? "").trim()).filter(Boolean)));
  const wantGroup = normalized.includes("group");
  const userIds = normalized
    .filter((t) => t.startsWith("user:"))
    .map((t) => Number(t.slice(5)))
    .filter((n) => Number.isFinite(n) && n > 0);

  const deliveries: { chatId: string; label: string }[] = [];
  const seenChatIds = new Set<string>();

  if (wantGroup) {
    const groupChatId = (process.env.TELEGRAM_GROUP_CHAT_ID || "").trim();
    if (groupChatId) {
      seenChatIds.add(groupChatId);
      deliveries.push({ chatId: groupChatId, label: "Nhóm chung" });
    }
  }

  if (userIds.length > 0) {
    try {
      const { data: users, error } = await supabaseAdmin
        .from("pbh_users")
        .select("id, full_name, telegram_chat_id, is_active")
        .in("id", userIds)
        .eq("is_active", true);
      if (!error && Array.isArray(users)) {
        for (const u of users as any[]) {
          const cid = String(u.telegram_chat_id || "").trim();
          if (!cid || seenChatIds.has(cid)) continue;
          seenChatIds.add(cid);
          deliveries.push({ chatId: cid, label: u.full_name || `User #${u.id}` });
        }
      }
    } catch {
      /* cột telegram_chat_id chưa migrate */
    }
  }

  if (deliveries.length === 0) {
    return { sent: 0, failed: [] };
  }

  const results = await Promise.all(
    deliveries.map(async (d) => {
      const res = await sendTelegramMessage(text, d.chatId);
      return { ...d, ...res };
    })
  );

  let sent = 0;
  const failed: { label: string; error: string }[] = [];
  for (const r of results) {
    if (r.ok) sent++;
    else failed.push({ label: r.label, error: r.error || "Không gửi được" });
  }
  return { sent, failed };
}

export interface RecentTelegramChat {
  chat_id: string;
  name: string;
  username: string | null;
  type: string;
}

// Quét danh sách người vừa bấm /start hoặc nhắn tin cho Bot (qua getUpdates)
// giúp Admin chọn nhanh Chat ID mà không cần hỏi từng người tra @userinfobot.
export async function fetchRecentTelegramChats(): Promise<{
  chats: RecentTelegramChat[];
  error?: string;
}> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { chats: [], error: "Chưa cấu hình TELEGRAM_BOT_TOKEN trên server." };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=100`, {
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      const desc = String(data?.description || "Không đọc được danh sách từ Bot");
      if (res.status === 409 || /webhook/i.test(desc)) {
        return {
          chats: [],
          error: "Bot đang bật Webhook nên không quét tự động được. Bạn có thể nhập trực tiếp Chat ID.",
        };
      }
      return { chats: [], error: desc };
    }

    const byId = new Map<string, RecentTelegramChat>();
    const updates: any[] = Array.isArray(data.result) ? data.result : [];
    for (let i = updates.length - 1; i >= 0; i--) {
      const u = updates[i];
      const msg = u?.message || u?.edited_message || u?.callback_query?.message || u?.my_chat_member;
      const chat = msg?.chat;
      if (!chat?.id) continue;
      const chatId = String(chat.id);
      if (byId.has(chatId)) continue;
      const name =
        chat.type === "private"
          ? [chat.first_name, chat.last_name].filter(Boolean).join(" ").trim() || chat.username || chatId
          : chat.title || chatId;
      byId.set(chatId, {
        chat_id: chatId,
        name,
        username: chat.username || null,
        type: chat.type || "private",
      });
    }
    return { chats: Array.from(byId.values()) };
  } catch (err: any) {
    return { chats: [], error: err?.message || "Lỗi kết nối Telegram API" };
  }
}
