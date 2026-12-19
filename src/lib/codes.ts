import crypto from "crypto";

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// Sinh mã tra cứu ngẫu nhiên an toàn bằng crypto.randomBytes (12 ký tự A-Z0-9).
export function generateSearchCode(length = 12): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

// Chia mảng thành từng nhóm nhỏ để tránh vượt giới hạn URL query string của PostgREST (.in()).
export function chunkArray<T>(items: T[], size = 150): T[][] {
  if (items.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
