"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Printer, ArrowLeft, Eye, EyeOff, Check, PenLine } from "lucide-react";
import { WarrantySheet } from "@/components/WarrantySheet";
import { MarkPrintedModal } from "@/components/MarkPrintedModal";
import { useAppDialog } from "@/components/AppDialogProvider";
import { DEFAULT_PROFILES, type TemplateProfile, type TicketLike } from "@/lib/print-template";
import { DEFAULT_SETTINGS, type AppSettings } from "@/lib/settings";

interface Ticket extends TicketLike {
  id: number;
  trang_thai: string;
  ma_tra_cuu: string;
  nguoi_dang_ky?: string | null;
}

export default function InLoPage() {
  const { notify } = useAppDialog();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [profiles, setProfiles] = useState<TemplateProfile[]>(DEFAULT_PROFILES);
  const [profileKey, setProfileKey] = useState("nua_tren");
  const [showBg, setShowBg] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showMarkModal, setShowMarkModal] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [showSig, setShowSig] = useState(false);

  useEffect(() => {
    const ids = (new URLSearchParams(window.location.search).get("ids") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    fetch("/api/print-template").then((r) => r.json()).then((d) => {
      if (Array.isArray(d) && d.length) setProfiles(d);
    }).catch(() => {});

    fetch("/api/settings?full=1").then((r) => r.json()).then((d) => {
      if (d && !d.error) {
        setSettings(d);
        setShowSig(!!d.signature_enabled && !!d.signature_data_url);
      }
    }).catch(() => {});

    if (ids.length === 0) {
      setLoading(false);
      return;
    }
    fetch(`/api/tickets?ids=${encodeURIComponent(ids.join(","))}&order=asc`)
      .then((r) => r.json())
      .then((list) => {
        setTickets(Array.isArray(list) ? list.filter((t) => t && !t.error) : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const profile = profiles.find((p) => p.profile_key === profileKey) || profiles[0];
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const unprintedTickets = tickets.filter((t) => t.trang_thai !== "da_in");

  function openMarkModal() {
    if (unprintedTickets.length === 0) {
      notify("Tất cả phiếu trong lô này đã ở trạng thái đã in.", "info");
      return;
    }
    setShowMarkModal(true);
  }

  async function confirmMarkAllPrinted(notifyTargets: string[], notifyNote: string) {
    const unprintedIds = unprintedTickets.map((t) => t.id);
    if (unprintedIds.length === 0) {
      setShowMarkModal(false);
      return;
    }
    const res = await fetch("/api/tickets/bulk", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ids: unprintedIds,
        trang_thai: "da_in",
        notify_targets: notifyTargets,
        notify_note: notifyNote,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Gặp lỗi khi cập nhật.");
    }
    setTickets((prev) => prev.map((t) => ({ ...t, trang_thai: "da_in" })));
    setShowMarkModal(false);
    if (Array.isArray(data?.telegram?.failed) && data.telegram.failed.length > 0) {
      const names = data.telegram.failed.map((f: any) => `${f.label} (${f.error})`).join("\n• ");
      notify(`Đã đánh dấu Đã in ${unprintedIds.length} phiếu, nhưng không gửi được Telegram cho:\n• ${names}`, "warning");
    } else if (data?.telegram?.sent > 0) {
      notify(`Đã đánh dấu Đã in ${unprintedIds.length} phiếu và gửi Telegram (${data.telegram.sent}).`, "success");
    } else {
      notify(`Đã đánh dấu Đã in ${unprintedIds.length} phiếu.`, "success");
    }
  }

  if (loading) {
    return <div className="flex-1 p-10 text-center text-slate-500 no-print">Đang tải phiếu...</div>;
  }
  if (tickets.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 p-10 no-print">
        <p className="text-slate-500">Không có phiếu nào để in.</p>
        <Link href="/admin" className="rounded-lg bg-slate-200 px-4 py-2 text-slate-700">Về danh sách</Link>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-slate-800">
      {/* Thanh điều khiển */}
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-slate-900 px-6 py-4 text-white">
        <div className="flex items-center gap-3">
          <Link href="/admin" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="font-bold text-base">In hàng loạt — {tickets.length} phiếu</h1>
            <p className="text-xs text-slate-400">Mỗi phiếu 1 trang A5. Kiểm tra rồi in.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-slate-800 p-0.5">
            {profiles.map((p) => (
              <button
                key={p.profile_key}
                onClick={() => setProfileKey(p.profile_key)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  profileKey === p.profile_key ? "bg-brand-600 text-white" : "text-slate-300 hover:text-white"
                }`}
              >
                {p.ten}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowBg((v) => !v)}
            className="flex items-center gap-1.5 rounded bg-slate-800 px-3 py-2 text-sm font-medium hover:bg-slate-700"
          >
            {showBg ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            {showBg ? "Ẩn phôi nền" : "Hiện phôi nền"}
          </button>
          {settings.signature_data_url && (
            <button
              onClick={() => setShowSig((v) => !v)}
              className={`flex items-center gap-1.5 rounded px-3 py-2 text-sm font-medium transition ${
                showSig ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
              title="Bật/Tắt chữ ký in sẵn trên tất cả phiếu"
            >
              <PenLine className="h-4 w-4" />
              {showSig ? "Đã ký sẵn" : "Ký sẵn"}
            </button>
          )}
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded bg-brand-600 px-4 py-2 text-sm font-semibold hover:bg-brand-700"
          >
            <Printer className="h-4 w-4" /> In tất cả (Ctrl+P)
          </button>
          {unprintedTickets.length > 0 ? (
            <button
              onClick={openMarkModal}
              className="flex items-center gap-1.5 rounded bg-amber-500 px-4 py-2 text-sm font-semibold hover:bg-amber-600"
            >
              <Check className="h-4 w-4" /> Đã in tất cả ({unprintedTickets.length})
            </button>
          ) : (
            <span className="flex items-center gap-1.5 rounded bg-emerald-600/20 border border-emerald-500/40 px-3.5 py-2 text-sm font-semibold text-emerald-300">
              <Check className="h-4 w-4" /> Tất cả đã in
            </span>
          )}
        </div>
      </div>

      {/* Các phôi */}
      <div className="batch-print-wrap flex-1 overflow-auto p-6 flex flex-col items-center gap-6 no-print-bg">
        {tickets.map((t) => (
          <div key={t.id} className="batch-sheet shadow-2xl">
            <WarrantySheet
              ticket={t}
              profile={profile}
              qrUrl={`${origin}/lookup/${t.ma_tra_cuu}`}
              showBg={showBg}
              domId=""
              signatureSrc={showSig ? settings.signature_data_url : ""}
              signatureWidthMm={settings.signature_width_mm}
            />
          </div>
        ))}
      </div>

      {showMarkModal && (
        <MarkPrintedModal
          title={`Xác nhận đã in ${unprintedTickets.length} phiếu`}
          subtitle={
            unprintedTickets.length === 1
              ? `#${unprintedTickets[0].so_phieu} · ${unprintedTickets[0].ten_khach_hang}`
              : `${Array.from(new Set(unprintedTickets.map((t) => t.ten_khach_hang))).slice(0, 2).join(", ")}`
          }
          suggestedNames={unprintedTickets.map((t) => t.nguoi_dang_ky)}
          onClose={() => setShowMarkModal(false)}
          onConfirm={confirmMarkAllPrinted}
        />
      )}

      <style jsx global>{`
        @media print {
          .no-print {
            display: none !important;
          }
          @page {
            size: A5 landscape;
            margin: 0;
          }
          html,
          body {
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          .batch-print-wrap {
            display: block !important;
            overflow: visible !important;
            padding: 0 !important;
            margin: 0 !important;
            gap: 0 !important;
            background: white !important;
            background-image: none !important;
          }
          .batch-sheet {
            width: 210mm !important;
            height: 148mm !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            page-break-after: always;
            break-after: page;
          }
          .batch-sheet:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
        .no-print-bg {
          background-image: radial-gradient(#475569 1px, transparent 1px);
          background-size: 16px 16px;
        }
      `}</style>
    </div>
  );
}
