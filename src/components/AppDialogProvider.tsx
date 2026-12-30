"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, Info, AlertTriangle, XCircle, X } from "lucide-react";

export type ToastVariant = "success" | "info" | "warning" | "error";

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

interface AppDialogContextValue {
  notify: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  confirm: (options: ConfirmOptions | string) => Promise<boolean>;
}

const AppDialogContext = createContext<AppDialogContextValue | null>(null);

const VARIANT_STYLE: Record<
  ToastVariant,
  { wrap: string; icon: React.ComponentType<{ className?: string }>; iconCls: string }
> = {
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-900",
    icon: CheckCircle2,
    iconCls: "text-emerald-600",
  },
  info: {
    wrap: "border-brand-200 bg-white text-slate-800",
    icon: Info,
    iconCls: "text-brand-600",
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-900",
    icon: AlertTriangle,
    iconCls: "text-amber-600",
  },
  error: {
    wrap: "border-red-200 bg-red-50 text-red-900",
    icon: XCircle,
    iconCls: "text-red-600",
  },
};

export function AppDialogProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const nextId = useRef(1);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, variant: ToastVariant = "info", durationMs?: number) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      const ttl = durationMs ?? (variant === "error" || variant === "warning" ? 6000 : 3800);
      if (ttl > 0) {
        window.setTimeout(() => dismissToast(id), ttl);
      }
    },
    [dismissToast]
  );

  const confirm = useCallback((options: ConfirmOptions | string) => {
    const opts: ConfirmOptions = typeof options === "string" ? { message: options } : options;
    return new Promise<boolean>((resolve) => {
      setConfirmState({ ...opts, resolve });
    });
  }, []);

  const closeConfirm = useCallback((val: boolean) => {
    setConfirmState((curr) => {
      if (curr) curr.resolve(val);
      return null;
    });
  }, []);

  // ESC đóng hộp thoại xác nhận
  useEffect(() => {
    if (!confirmState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeConfirm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmState, closeConfirm]);

  return (
    <AppDialogContext.Provider value={{ notify, confirm }}>
      {children}

      {/* Khay thông báo nổi (không in ra giấy) */}
      {toasts.length > 0 && (
        <div className="no-print pointer-events-none fixed right-4 top-4 z-[70] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
          {toasts.map((t) => {
            const st = VARIANT_STYLE[t.variant];
            const Icon = st.icon;
            return (
              <div
                key={t.id}
                role="status"
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-lg ${st.wrap}`}
              >
                <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${st.iconCls}`} />
                <div className="min-w-0 flex-1 whitespace-pre-line break-words leading-snug">
                  {t.message}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-black/5 hover:text-slate-700"
                  aria-label="Đóng thông báo"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Hộp thoại xác nhận trong app (thay window.confirm) */}
      {confirmState && (
        <div
          className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          onClick={() => closeConfirm(false)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 p-5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  confirmState.danger ? "bg-red-100 text-red-600" : "bg-brand-50 text-brand-600"
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  {confirmState.title || "Xác nhận thao tác"}
                </h3>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-600">
                  {confirmState.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => closeConfirm(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                {confirmState.cancelText || "Hủy"}
              </button>
              <button
                type="button"
                onClick={() => closeConfirm(true)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition ${
                  confirmState.danger
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-brand-600 hover:bg-brand-700"
                }`}
              >
                {confirmState.confirmText || "Đồng ý"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppDialogContext.Provider>
  );
}

export function useAppDialog(): AppDialogContextValue {
  const ctx = useContext(AppDialogContext);
  if (!ctx) {
    return {
      notify: () => {},
      confirm: async () => false,
    };
  }
  return ctx;
}
