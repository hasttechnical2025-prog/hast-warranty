"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { SlidersHorizontal, Cpu, Crop, Users, ChevronRight } from "lucide-react";
import { AdminSettingsTabs } from "@/components/AdminSettingsTabs";

// Trang "hub" quản trị — chủ yếu cho mobile (vào từ tab đáy "Quản lý").
// Trên PC vẫn dùng được, nhưng PC thường điều hướng bằng pill "Cài đặt" + tab con.
const ITEMS = [
  {
    href: "/admin/nguoi-dung",
    label: "Người dùng",
    desc: "Thêm, sửa, khoá tài khoản; cấp link/QR cho nhân viên",
    icon: Users,
    tint: "bg-brand-50 text-brand-600",
  },
  {
    href: "/admin/models",
    label: "Model máy",
    desc: "Danh mục model; mặc định bản chụp & thời hạn bảo hành",
    icon: Cpu,
    tint: "bg-emerald-50 text-emerald-600",
  },
  {
    href: "/admin/cai-dat",
    label: "Hệ thống",
    desc: "Thương hiệu, logo, nội dung phôi & tra cứu",
    icon: SlidersHorizontal,
    tint: "bg-amber-50 text-amber-600",
  },
  {
    href: "/admin/can-phoi",
    label: "Căn phôi",
    desc: "Canh lề in khớp phôi A5 (nên làm trên máy tính)",
    icon: Crop,
    tint: "bg-slate-100 text-slate-500",
  },
];

export default function QuanLyHubPage() {
  const [draftCount, setDraftCount] = useState(0);

  useEffect(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d)) setDraftCount(d.filter((m: any) => m.is_draft).length);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="flex-1 flex flex-col">
      {/* PC vẫn thấy thanh tab con quen thuộc; mobile đã có hub bên dưới */}
      <div className="hidden md:block">
        <AdminSettingsTabs />
      </div>

      <div className="mx-auto w-full max-w-3xl px-4 py-6">
        <h1 className="mb-1 text-xl font-bold text-slate-800">Quản lý</h1>
        <p className="mb-5 text-sm text-slate-500">Cấu hình hệ thống và dữ liệu danh mục.</p>

        <ul className="space-y-3">
          {ITEMS.map(({ href, label, desc, icon: Icon, tint }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300 active:bg-slate-50"
              >
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tint}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{label}</span>
                    {href === "/admin/models" && draftCount > 0 && (
                      <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                        {draftCount} nháp
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-slate-500">{desc}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
