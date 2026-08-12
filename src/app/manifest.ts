import type { MetadataRoute } from "next";

// PWA manifest -> cho phép "Thêm vào màn hình chính" và mở full-screen như app.
// Next tự chèn <link rel="manifest"> và phục vụ tại /manifest.webmanifest.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Phiếu Bảo hành HSTC",
    short_name: "BH HSTC",
    description: "Đăng ký, quản lý và in phiếu bảo hành",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f8fafc",
    theme_color: "#1e3a6a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Icon full-bleed nền navy -> dùng luôn cho maskable (Android bo góc không bị cắt nội dung).
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
