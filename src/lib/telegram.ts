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

export async function sendTelegramMessage(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_GROUP_CHAT_ID;

  if (!token || !chatId) {
    console.warn("Telegram configuration missing (TELEGRAM_BOT_TOKEN or TELEGRAM_GROUP_CHAT_ID). Message skipped.");
    return false;
  }

  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: "HTML",
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Telegram API error:", errText);
      return false;
    }

    return true;
  } catch (error) {
    console.error("Error sending Telegram message:", error);
    return false;
  }
}
