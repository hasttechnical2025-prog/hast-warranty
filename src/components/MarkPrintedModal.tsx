"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { X, Send, Check, Users, User as UserIcon, BellOff, AlertCircle } from "lucide-react";

interface RecipientUser {
  id: number;
  full_name: string;
  role: string;
}

interface RecipientsResp {
  has_bot: boolean;
  has_group: boolean;
  missing_migration?: boolean;
  current_user_id: number;
  current_user_name: string;
  users: RecipientUser[];
}

interface MarkPrintedModalProps {
  title: string;
  subtitle?: string;
  /** Tên người đăng ký của phiếu để tự động gợi ý chọn (nếu khác người đang in) */
  suggestedNames?: (string | null | undefined)[];
  onClose: () => void;
  onConfirm: (notifyTargets: string[], notifyNote: string) => Promise<void>;
}

const ROLE_TAG: Record<string, string> = {
  guest: "Nhân viên",
  manager: "Manager",
  admin: "Admin",
};

export function MarkPrintedModal({
  title,
  subtitle,
  suggestedNames = [],
  onClose,
  onConfirm,
}: MarkPrintedModalProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<RecipientsResp | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const suggestedSet = useMemo(() => {
    return new Set(
      suggestedNames
        .map((n) => String(n || "").trim().toLowerCase())
        .filter(Boolean)
    );
  }, [suggestedNames]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/telegram/recipients")
      .then((r) => r.json())
      .then((d: RecipientsResp) => {
        if (cancelled) return;
        setData(d);
        // Gợi ý tick sẵn người đăng ký phiếu (nếu có Telegram và KHÔNG phải chính người đang thao tác)
        const auto: string[] = [];
        if (Array.isArray(d?.users)) {
          for (const u of d.users) {
            if (
              u.id !== d.current_user_id &&
              suggestedSet.has(u.full_name.trim().toLowerCase())
            ) {
              auto.push(`user:${u.id}`);
            }
          }
        }
        setSelected(auto);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setErr("Không tải được danh sách người nhận Telegram.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [suggestedSet]);

  const toggle = (key: string) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setErr("");
    try {
      await onConfirm(selected, note.trim());
    } catch (e: any) {
      setErr(e?.message || "Cập nhật thất bại.");
      setSubmitting(false);
    }
  };

  const selectedCount = selected.length;
  const confirmLabel = submitting
    ? "Đang xử lý..."
    : selectedCount === 0
    ? "Xác nhận đã in (không gửi Tele)"
    : selectedCount === 1 && selected[0] === "group"
    ? "Xác nhận đã in & gửi Nhóm"
    : `Xác nhận đã in & gửi Telegram (${selectedCount})`;

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-brand-600 px-5 py-4 text-white">
          <div className="min-w-0">
            <h3 className="text-base font-bold leading-snug">{title}</h3>
            {subtitle && <p className="mt-0.5 truncate text-xs text-brand-100">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[70vh] overflow-y-auto p-5 space-y-4">
          {err && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{err}</span>
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-400">
              Đang tải danh sách người nhận Telegram...
            </div>
          ) : !data?.has_bot ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
              Chưa cấu hình <code>TELEGRAM_BOT_TOKEN</code> trên máy chủ nên chỉ cập nhật trạng thái{" "}
              <b>Đã in</b> (không gửi Telegram).
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-slate-800">
                  Gửi thông báo Telegram cho:
                </label>
                {selectedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelected([])}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                  >
                    <BellOff className="h-3.5 w-3.5" /> Bỏ chọn (không gửi)
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {/* Tùy chọn Nhóm chung */}
                {data.has_group && (
                  <label
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition ${
                      selected.includes("group")
                        ? "border-brand-500 bg-brand-50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes("group")}
                      onChange={() => toggle("group")}
                      className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600">
                      <Users className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800">Nhóm Telegram chung</span>
                      <span className="block text-[11px] text-slate-500">Gửi vào nhóm chung của công ty</span>
                    </span>
                  </label>
                )}

                {/* Từng cá nhân đã gắn Telegram Chat ID */}
                {data.users.length > 0 ? (
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                    {data.users.map((u) => {
                      const key = `user:${u.id}`;
                      const checked = selected.includes(key);
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 transition ${
                            checked
                              ? "border-brand-500 bg-brand-50"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggle(key)}
                            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                          />
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <UserIcon className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800">
                              {u.full_name}
                            </span>
                            <span className="block text-[11px] text-slate-500">
                              {ROLE_TAG[u.role] || u.role} · nhắn riêng qua Bot
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                    Chưa có nhân viên nào gắn <b>Telegram Chat ID</b>.{" "}
                    <Link href="/admin/nguoi-dung" className="font-semibold text-brand-600 hover:underline">
                      Vào Người dùng để gắn
                    </Link>
                    .
                  </div>
                )}
              </div>

              {/* Ghi chú tùy chọn */}
              {selectedCount > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Ghi chú kèm theo (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="VD: Đã để ở bàn lễ tân, mang theo phụ lục..."
                    maxLength={200}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              )}

              {selectedCount === 0 && (
                <p className="text-[11px] text-slate-400">
                  Không chọn ai = chỉ chuyển trạng thái sang <b>Đã in</b>, không gửi tin nhắn Telegram.
                </p>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || loading}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:opacity-50 ${
              selectedCount > 0
                ? "bg-brand-600 hover:bg-brand-700"
                : "bg-amber-500 hover:bg-amber-600"
            }`}
          >
            {selectedCount > 0 ? <Send className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
