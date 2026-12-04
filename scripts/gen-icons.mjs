import sharp from "sharp";
import { writeFile } from "node:fs/promises";

const BG = "#E9F0F8";   // nen xanh nhat
const NAVY = "#1E3A5F"; // than may
const RED = "#E0212B";  // do Sieu Thanh (dau tick)

// Bieu tuong may + tick, dinh nghia trong he toa do 150, scale/center vao 512.
const motif = `
  <rect x="50" y="34" width="50" height="28" rx="4" fill="${NAVY}"/>
  <rect x="38" y="56" width="74" height="44" rx="9" fill="${NAVY}"/>
  <circle cx="98" cy="70" r="4.5" fill="#FFFFFF"/>
  <rect x="52" y="90" width="46" height="30" rx="4" fill="#FFFFFF" stroke="${NAVY}" stroke-width="2"/>
  <path d="M60,108 L68,116 L86,98" fill="none" stroke="${RED}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
`;

// canvas 512, nen day (OS tu bo goc). Motif scale ~3.4, can giua, chua trong vung an toan.
const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${BG}"/>
  <g transform="translate(-6,-13) scale(3.49)">${motif}</g>
</svg>`;

const targets = [
  ["public/icon-512.png", 512],
  ["public/icon-192.png", 192],
  ["src/app/apple-icon.png", 180],
  ["src/app/icon.png", 256],
];

// luu ban SVG goc de chinh sau nay
await writeFile("scripts/icon-source.svg", svg(512), "utf8");

for (const [out, size] of targets) {
  await sharp(Buffer.from(svg(size))).png().toFile(out);
  console.log("OK ->", out, size + "px");
}
