"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FilePlus, ListChecks, Settings2 } from "lucide-react";

type Role = "guest" | "manager" | "admin" | null;

// Khu cài đặt/quản lý (admin) — để tab "Duyệt" không sáng nhầm khi ở các trang này.
const QUANLY_PREFIXES = ["/admin/quan-ly", "/admin/cai-dat", "/admin/models", "/admin/can-phoi", "/admin/nguoi-dung"];

// Thanh điều hướng đáy — CHỈ cho mobile (ẩn ở >= md).
// Mobile chỉ cần 2 việc: Đăng ký + Duyệt. Guest chỉ đăng ký nên không cần thanh này.
export function MobileTabBar() {
  const pathname = usePathname();
  const [role, setRole] = useState<Role>(null);

  useEffect(() => {
    fetch("/api/admin/me")
      .then((r) => r.json())
      .then((d) => setRole(d.authenticated ? d.role : null))
      .catch(() => setRole(null));
  }, [pathname]);

  // Mỗi khi đổi trang (chuyển tab), cuộn lên đầu — tránh bị "treo" ở vị trí tab cũ.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Ẩn ở trang tra cứu khách + trang đăng nhập (giống Header).
  if (pathname?.startsWith("/lookup") || pathname?.startsWith("/admin/login")) return null;
  // Chỉ hiện cho manager/admin (có cả đăng ký lẫn duyệt).
  if (role !== "manager" && role !== "admin") return null;

  const isAdmin = role === "admin";
  const regActive = pathname === "/" || pathname === "/hang-loat";
  const quanLyActive = QUANLY_PREFIXES.some((p) => pathname.startsWith(p));
  const duyetActive = pathname.startsWith("/admin") && !quanLyActive;

  // Tab đang chọn: nền + chữ xanh đậm, có vạch chỉ báo trên đỉnh.
  // Tab không chọn: xám nhạt để phân biệt rõ ràng.
  const item = (active: boolean) =>
    `relative flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-xs font-semibold transition-colors ${
      active ? "text-brand-700" : "text-slate-400"
    }`;

  return (
    <>
      {/* Chừa chỗ để nội dung không bị thanh cố định che */}
      <div className="no-print h-16 md:hidden" aria-hidden />
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(0,0,0,0.04)] md:hidden">
        <Link href="/" className={item(regActive)} aria-current={regActive ? "page" : undefined}>
          {regActive && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-brand-600" aria-hidden />}
          <FilePlus className={`h-6 w-6 ${regActive ? "" : "stroke-[1.75]"}`} />
          Đăng ký
        </Link>
        <Link href="/admin" className={item(duyetActive)} aria-current={duyetActive ? "page" : undefined}>
          {duyetActive && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-brand-600" aria-hidden />}
          <ListChecks className={`h-6 w-6 ${duyetActive ? "" : "stroke-[1.75]"}`} />
          Duyệt
        </Link>
        {isAdmin && (
          <Link href="/admin/quan-ly" className={item(quanLyActive)} aria-current={quanLyActive ? "page" : undefined}>
            {quanLyActive && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-brand-600" aria-hidden />}
            <Settings2 className={`h-6 w-6 ${quanLyActive ? "" : "stroke-[1.75]"}`} />
            Quản lý
          </Link>
        )}
      </nav>
    </>
  );
}
