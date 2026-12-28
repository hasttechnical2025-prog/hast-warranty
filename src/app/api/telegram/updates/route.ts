import { NextResponse } from "next/server";
import { requireRole } from "@/lib/session";
import { fetchRecentTelegramChats } from "@/lib/telegram";

export const dynamic = "force-dynamic";

// Quét những người vừa bấm /start hoặc nhắn tin cho Bot để Admin gán Chat ID nhanh.
export async function GET() {
  if (!(await requireRole("admin"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await fetchRecentTelegramChats();
  if (result.error) {
    return NextResponse.json(result, { status: 400 });
  }
  return NextResponse.json(result);
}
