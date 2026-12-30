"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Printer, CheckCircle, Clock, Pencil, Hourglass, CheckCheck, XCircle, ClipboardList, AlertTriangle, FileSpreadsheet, Ban, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { EditTicketModal } from "@/components/EditTicketModal";
import { ImportTicketsModal } from "@/components/ImportTicketsModal";
import { MarkPrintedModal } from "@/components/MarkPrintedModal";
import { useAppDialog } from "@/components/AppDialogProvider";

const PAGE_SIZE = 100;

const STAT_CARDS = [
  { key: null as string | null, label: "Tổng phiếu", icon: ClipboardList, tint: "bg-brand-50 text-brand-600", field: "total" as const },
  { key: "cho_duyet", label: "Chờ duyệt", icon: Hourglass, tint: "bg-orange-50 text-orange-600", field: "cho_duyet" as const },
  { key: "cho_in", label: "Chờ in", icon: Clock, tint: "bg-amber-50 text-amber-600", field: "cho_in" as const },
  { key: "da_in", label: "Đã in", icon: CheckCircle, tint: "bg-emerald-50 text-emerald-600", field: "da_in" as const },
];

interface Ticket {
  id: number;
  so_phieu: number | null;
  ngay_mua: string;
  ten_khach_hang: string;
  model_name: string;
  serial: string | null;
  nguoi_dang_ky: string | null;
  trang_thai: string;
  created_at: string;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { notify, confirm } = useAppDialog();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filter, setFilter] = useState<string>("cho_duyet");
  const [search, setSearch] = useState<string>("");
  const [editId, setEditId] = useState<number | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [markModalTickets, setMarkModalTickets] = useState<Ticket[] | null>(null);
  const [role, setRole] = useState<string>("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [counts, setCounts] = useState<{ cho_duyet: number; cho_in: number; da_in: number; total: number }>({
    cho_duyet: 0, cho_in: 0, da_in: 0, total: 0,
  });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [page, setPage] = useState<number>(1);
  const [totalItems, setTotalItems] = useState<number>(0);

  const handlePrintRange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rangeStart || !rangeEnd) return;
    setLoading(true);
    try {
      // Lọc bỏ phiếu đã huỷ và sắp xếp tăng dần theo số phiếu để in đúng thứ tự giấy
      const res = await fetch(
        `/api/tickets?start_so_phieu=${encodeURIComponent(rangeStart)}&end_so_phieu=${encodeURIComponent(rangeEnd)}&exclude_status=huy&order=asc`
      );
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const ids = data.map((d: any) => d.id).join(",");
        router.push(`/admin/in-lo?ids=${ids}`);
      } else {
        notify("Không tìm thấy phiếu hợp lệ nào trong khoảng này.", "warning");
        setLoading(false);
      }
    } catch {
      notify("Lỗi truy vấn dữ liệu.", "error");
      setLoading(false);
    }
  };

  const selectedTickets = tickets.filter((t) => selectedIds.includes(t.id));
  const selectedPendingIds = selectedTickets.filter((t) => t.trang_thai === "cho_duyet").map((t) => t.id);
  const selectedPrintableIds = selectedTickets
    .filter((t) => t.trang_thai === "cho_in" || t.trang_thai === "da_in")
    .map((t) => t.id);
  const selectedToMarkPrintedIds = selectedTickets.filter((t) => t.trang_thai === "cho_in").map((t) => t.id);

  const handlePrintSelected = () => {
    if (selectedPrintableIds.length > 0) {
      router.push(`/admin/in-lo?ids=${selectedPrintableIds.join(",")}`);
    }
  };

  const handleApproveSelected = async () => {
    if (selectedPendingIds.length === 0) return;
    const ok = await confirm({
      title: "Duyệt hàng loạt",
      message: `Duyệt và cấp số phiếu cho ${selectedPendingIds.length} yêu cầu đã chọn?`,
      confirmText: "Duyệt & cấp số",
    });
    if (!ok) return;
    setLoading(true);
    try {
      const res = await fetch("/api/tickets/bulk", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedPendingIds, trang_thai: "cho_in" }),
      });
      if (res.ok) {
        notify(`Đã duyệt và cấp số cho ${selectedPendingIds.length} phiếu.`, "success");
        setSelectedIds([]);
        fetchTickets();
      } else {
        const d = await res.json().catch(() => ({}));
        notify(d.error || "Duyệt hàng loạt thất bại.", "error");
        setLoading(false);
      }
    } catch {
      notify("Không kết nối được server.", "error");
      setLoading(false);
    }
  };

  const handleMarkSelectedPrinted = () => {
    const list = selectedTickets.filter((t) => t.trang_thai === "cho_in");
    if (list.length === 0) return;
    setMarkModalTickets(list);
  };

  const handleConfirmMarkPrinted = async (notifyTargets: string[], notifyNote: string) => {
    if (!markModalTickets || markModalTickets.length === 0) return;
    let res: Response;
    if (markModalTickets.length === 1) {
      res = await fetch(`/api/tickets/${markModalTickets[0].id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trang_thai: "da_in",
          notify_targets: notifyTargets,
          notify_note: notifyNote,
        }),
      });
    } else {
      res = await fetch("/api/tickets/bulk", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: markModalTickets.map((t) => t.id),
          trang_thai: "da_in",
          notify_targets: notifyTargets,
          notify_note: notifyNote,
        }),
      });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Cập nhật thất bại.");
    }
    const count = markModalTickets.length;
    setMarkModalTickets(null);
    setSelectedIds([]);
    fetchTickets();
    if (Array.isArray(data?.telegram?.failed) && data.telegram.failed.length > 0) {
      const names = data.telegram.failed.map((f: any) => `${f.label} (${f.error})`).join("\n• ");
      notify(`Đã đánh dấu Đã in, nhưng không gửi được Telegram cho:\n• ${names}`, "warning");
    } else if (data?.telegram?.sent > 0) {
      notify(`Đã đánh dấu Đã in ${count} phiếu và gửi Telegram (${data.telegram.sent}).`, "success");
    } else {
      notify(`Đã đánh dấu Đã in ${count} phiếu.`, "success");
    }
  };

  const fetchCounts = () => {
    fetch("/api/tickets/counts").then((r) => r.json()).then((d) => { if (d && !d.error) setCounts(d); }).catch(() => {});
  };

  useEffect(() => {
    fetch("/api/admin/me").then((r) => r.json()).then((d) => setRole(d.role || "")).catch(() => {});
    fetchCounts();
  }, []);

  const fetchTickets = (targetPage = page) => {
    setLoading(true);
    const q = search.trim();
    // Có từ khoá -> tìm trên MỌI trạng thái; không -> lọc theo thẻ đang chọn.
    const base = q ? `/api/tickets?q=${encodeURIComponent(q)}` : `/api/tickets?status=${filter}`;
    const url = `${base}&paged=1&page=${targetPage}&pageSize=${PAGE_SIZE}`;
    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        if (data && Array.isArray(data.items)) {
          setTickets(data.items);
          setTotalItems(Number(data.total) || 0);
        } else if (Array.isArray(data)) {
          setTickets(data);
          setTotalItems(data.length);
        }
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load tickets", err);
        setLoading(false);
      });
    fetchCounts();
  };

  // Đổi bộ lọc hoặc từ khoá -> quay về trang 1
  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  // Tìm TRỰC TIẾP khi gõ (debounce) — không cần nhấn Enter (dự án chặn Enter submit).
  useEffect(() => {
    setSelectedIds([]); // Clear selection when filter, search, or page changes
    const t = setTimeout(() => fetchTickets(page), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, search, page]);

  const changeStatus = async (id: number, trang_thai: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/tickets/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trang_thai }),
      });
      if (!res.ok) {
        const d = await res.json();
        notify(d.error || "Cập nhật thất bại.", "error");
      } else {
        fetchTickets();
      }
    } catch {
      notify("Không kết nối được server.", "error");
    } finally {
      setBusyId(null);
    }
  };

  // Xoá HẲN 1 phiếu (chỉ admin) — không khôi phục được.
  const deleteTicket = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/tickets/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json();
        notify(d.error || "Xoá thất bại.", "error");
      } else {
        notify("Đã xóa phiếu khỏi hệ thống.", "success");
        setSelectedIds((prev) => prev.filter((x) => x !== id));
        fetchTickets();
      }
    } catch {
      notify("Không kết nối được server.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const formatDate = (isoString: string) => {
    const d = new Date(isoString);
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  };

  const isAdmin = role === "admin";

  const allVisibleIds = tickets.map((t) => t.id);
  const isAllSelected = allVisibleIds.length > 0 && selectedIds.length === allVisibleIds.length;

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allVisibleIds);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Nhãn trạng thái (dùng cho thẻ mobile).
  const statusBadge = (s: string) => {
    const map: Record<string, { t: string; c: string }> = {
      cho_duyet: { t: "Chờ duyệt", c: "bg-orange-100 text-orange-700" },
      cho_in: { t: "Chờ in", c: "bg-amber-100 text-amber-700" },
      da_in: { t: "Đã in", c: "bg-emerald-100 text-emerald-700" },
      huy: { t: "Đã hủy", c: "bg-slate-100 text-slate-500" },
    };
    const m = map[s] || { t: s, c: "bg-slate-100 text-slate-500" };
    return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${m.c}`}>{m.t}</span>;
  };

  // Các nút thao tác theo trạng thái + vai trò. Dùng chung cho BẢNG (PC) và THẺ (mobile).
  // big=true: nút to hơn cho mobile (chạm ≥44px). Logic/handlers giữ nguyên.
  const renderActions = (t: Ticket, big = false) => {
    const btn = big ? "rounded-xl p-2.5" : "rounded-lg p-2";
    const ic = big ? "h-5 w-5" : "h-4 w-4";
    return (
      <div className={`flex items-center ${big ? "gap-2" : "justify-end gap-1.5"}`}>
        {isAdmin && (
          <button
            onClick={() => setEditId(t.id)}
            title="Sửa phiếu"
            className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200 transition`}
          >
            <Pencil className={ic} />
          </button>
        )}

        {t.trang_thai === "cho_duyet" ? (
          <>
            <button
              onClick={() => changeStatus(t.id, "cho_in")}
              disabled={busyId === t.id}
              title="Duyệt (cấp số phiếu)"
              className={`${btn} bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition disabled:opacity-50`}
            >
              <CheckCheck className={ic} />
            </button>
            <button
              onClick={async () => {
                const ok = await confirm({
                  title: "Từ chối yêu cầu",
                  message: `Từ chối phiếu ${t.so_phieu != null ? `#${t.so_phieu}` : "này"}? Phiếu chưa được cấp số nên sẽ không chiếm số phiếu.`,
                  confirmText: "Từ chối",
                  danger: true,
                });
                if (ok) changeStatus(t.id, "huy");
              }}
              disabled={busyId === t.id}
              title="Từ chối"
              className={`${btn} bg-red-50 text-red-600 hover:bg-red-100 transition disabled:opacity-50`}
            >
              <XCircle className={ic} />
            </button>
          </>
        ) : (
          <>
            <Link
              href={`/admin/print/${t.id}`}
              title={t.trang_thai === "cho_in" ? "In phôi" : "In lại"}
              className={`${btn} transition ${
                t.trang_thai === "cho_in"
                  ? "bg-brand-100 text-brand-700 hover:bg-brand-200"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <Printer className={ic} />
            </Link>
            {t.trang_thai === "cho_in" && (
              <>
                <button
                  onClick={() => setMarkModalTickets([t])}
                  disabled={busyId === t.id}
                  title="Đánh dấu đã in & gửi Telegram"
                  className={`${btn} bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition disabled:opacity-50`}
                >
                  <CheckCircle className={ic} />
                </button>
                <button
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Hủy phiếu #${t.so_phieu}`,
                      message: `Hủy phiếu #${t.so_phieu}? Phiếu sẽ chuyển sang "Đã hủy" và không còn trong Chờ in (vẫn lưu, số phiếu #${t.so_phieu} bị giữ).`,
                      confirmText: "Hủy phiếu",
                      danger: true,
                    });
                    if (ok) changeStatus(t.id, "huy");
                  }}
                  disabled={busyId === t.id}
                  title="Hủy phiếu (chuyển sang Đã hủy)"
                  className={`${btn} bg-amber-50 text-amber-600 hover:bg-amber-100 transition disabled:opacity-50`}
                >
                  <Ban className={ic} />
                </button>
              </>
            )}
          </>
        )}

        {isAdmin && (
          <button
            onClick={async () => {
              const ok = await confirm({
                title: "Xóa hẳn phiếu",
                message: `XÓA HẲN phiếu ${t.so_phieu != null ? `#${t.so_phieu}` : "này"} khỏi hệ thống? Thao tác KHÔNG khôi phục được.`,
                confirmText: "Xóa hẳn",
                danger: true,
              });
              if (ok) deleteTicket(t.id);
            }}
            disabled={busyId === t.id}
            title="Xóa hẳn (không khôi phục)"
            className={`${btn} bg-red-50 text-red-600 hover:bg-red-100 transition disabled:opacity-50`}
          >
            <Trash2 className={ic} />
          </button>
        )}
      </div>
    );
  };

  // MOBILE: chỉ phục vụ DUYỆT — phiếu chờ duyệt mới có nút (Duyệt / Từ chối),
  // các trạng thái khác chỉ xem (in/sửa/xóa để trên bản PC).
  const renderMobileActions = (t: Ticket) => {
    if (t.trang_thai !== "cho_duyet") return null;
    return (
      <div className="flex items-center gap-2">
        <button
          onClick={() => changeStatus(t.id, "cho_in")}
          disabled={busyId === t.id}
          title="Duyệt (cấp số phiếu)"
          className="rounded-xl p-2.5 bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition disabled:opacity-50"
        >
          <CheckCheck className="h-5 w-5" />
        </button>
        <button
          onClick={async () => {
            const ok = await confirm({
              title: "Từ chối yêu cầu",
              message: `Từ chối phiếu ${t.so_phieu != null ? `#${t.so_phieu}` : "này"}? Phiếu chưa được cấp số nên sẽ không chiếm số phiếu.`,
              confirmText: "Từ chối",
              danger: true,
            });
            if (ok) changeStatus(t.id, "huy");
          }}
          disabled={busyId === t.id}
          title="Từ chối"
          className="rounded-xl p-2.5 bg-red-50 text-red-600 hover:bg-red-100 transition disabled:opacity-50"
        >
          <XCircle className="h-5 w-5" />
        </button>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 w-full flex-1 flex flex-col">
      <div className="mb-6 hidden md:block">
        <h1 className="text-2xl font-bold text-slate-800">Quản lý Phiếu Bảo hành</h1>
        <p className="text-slate-500 text-sm mt-1">Chọn thẻ bên dưới để lọc — duyệt yêu cầu rồi in phiếu khớp phôi A5.</p>
      </div>

      {/* Banner: có phiếu chờ duyệt */}
      {counts.cho_duyet > 0 && (
        <button
          onClick={() => setFilter("cho_duyet")}
          className="mb-4 flex w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-800 transition hover:bg-amber-100"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <span>
            <b>{counts.cho_duyet} yêu cầu</b> đang chờ duyệt — hãy duyệt trước khi in.
          </span>
        </button>
      )}

      {/* Tổng phiếu — mobile: dòng tổng quan (nhãn, KHÔNG phải nút lọc) */}
      <div className="mb-2 flex items-center justify-between rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-medium text-slate-500 md:hidden">
        <span>Tổng phiếu</span>
        <span className="text-base font-bold text-slate-800">{counts.total}</span>
      </div>

      {/* Thẻ lọc trạng thái — mobile: lưới cố định (không co dãn khi số liệu load) */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        {STAT_CARDS.filter((c) => c.key).map(({ key, label, field }) => {
          const active = filter === key;
          return (
            <button
              key={label}
              onClick={() => setFilter(key!)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2 text-center text-xs font-medium transition ${
                active
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              <span className={`text-lg font-bold leading-none ${active ? "text-white" : "text-slate-800"}`}>
                {counts[field]}
              </span>
              <span className="truncate leading-tight">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Thẻ KPI — PC/tablet: lưới thẻ lớn */}
      <div className="mb-6 hidden gap-3 sm:gap-4 md:grid md:grid-cols-2 lg:grid-cols-4">
        {STAT_CARDS.map(({ key, label, icon: Icon, tint, field }) => {
          // "Tổng phiếu" là nhãn thống kê — không phải nút lọc (thẻ phẳng, không hover/chọn).
          if (!key) {
            return (
              <div
                key={label}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left"
              >
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tint}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-slate-500">{label}</span>
                  <span className="block text-2xl font-bold text-slate-800">{counts[field]}</span>
                </span>
              </div>
            );
          }
          const active = filter === key;
          return (
            <button
              key={label}
              onClick={() => setFilter(key)}
              className={`flex items-center gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm transition cursor-pointer hover:border-brand-300 ${
                active ? "border-brand-500 ring-2 ring-brand-500/15" : "border-slate-200"
              }`}
            >
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tint}`}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-slate-500">{label}</span>
                <span className="block text-2xl font-bold text-slate-800">{counts[field]}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="mb-4 p-3 bg-brand-50 border border-brand-200 rounded-xl hidden md:flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-brand-800">
              Đang chọn: <b>{selectedIds.length} phiếu</b>
            </span>
            <button
              onClick={() => setSelectedIds([])}
              className="text-xs text-brand-600 hover:text-brand-800 underline font-medium"
            >
              Bỏ chọn tất cả
            </button>
          </div>
          <div className="flex items-center gap-2">
            {selectedPendingIds.length > 0 && (
              <button
                onClick={handleApproveSelected}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-bold shadow-sm transition cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" />
                Duyệt &amp; cấp số ({selectedPendingIds.length})
              </button>
            )}
            {selectedPrintableIds.length > 0 && (
              <button
                onClick={handlePrintSelected}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-sm font-bold shadow-sm transition cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                In hàng loạt ({selectedPrintableIds.length})
              </button>
            )}
            {selectedToMarkPrintedIds.length > 0 && (
              <button
                onClick={handleMarkSelectedPrinted}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 text-sm font-bold shadow-sm transition cursor-pointer"
              >
                <CheckCircle className="h-4 w-4" />
                Đánh dấu đã in ({selectedToMarkPrintedIds.length})
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex-1 flex flex-col">
        <div className="p-4 border-b border-slate-100 flex flex-wrap justify-between items-center bg-slate-50 gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[300px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm số phiếu, tên khách, serial..."
                className="w-full pl-9 pr-8 py-2 border border-slate-300 rounded-md bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  title="Xoá tìm kiếm"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <XCircle className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* In theo khoảng */}
            <form onSubmit={handlePrintRange} className="hidden md:flex items-center gap-2 bg-slate-100 p-1 rounded-lg border border-slate-200">
              <span className="text-xs font-semibold text-slate-500 px-1 hidden md:inline">Khoảng số phiếu:</span>
              <input
                type="number"
                placeholder="Từ số"
                value={rangeStart}
                onChange={(e) => setRangeStart(e.target.value)}
                className="w-16 sm:w-20 px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-500"
                required
              />
              <span className="text-slate-400 text-xs">→</span>
              <input
                type="number"
                placeholder="Đến số"
                value={rangeEnd}
                onChange={(e) => setRangeEnd(e.target.value)}
                className="w-16 sm:w-20 px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-brand-500"
                required
              />
              <button
                type="submit"
                className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded text-xs font-bold transition flex items-center gap-1 shadow-sm cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                In lô
              </button>
            </form>
          </div>

          {isAdmin && (
            <button
              onClick={() => setShowImport(true)}
              className="hidden md:inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Nhập dữ liệu cũ
            </button>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto flex-1">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-600 font-medium border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                </th>
                <th className="px-2 py-3">Số phiếu</th>
                <th className="px-4 py-3">Ngày bán</th>
                <th className="px-4 py-3 min-w-[200px]">Khách hàng</th>
                <th className="px-4 py-3">Người ĐK</th>
                <th className="px-4 py-3 max-w-[120px]">Model</th>
                <th className="px-4 py-3">Serial</th>
                <th className="sticky right-0 z-10 bg-slate-50 px-4 py-3 text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr><td colSpan={8} className="px-6 py-12 text-center text-slate-500">Đang tải dữ liệu...</td></tr>
              ) : tickets.length === 0 ? (
                <tr><td colSpan={8} className="px-6 py-12 text-center text-slate-500">{search.trim() ? `Không tìm thấy phiếu khớp "${search.trim()}".` : "Không có phiếu nào ở mục này."}</td></tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id} className="group hover:bg-slate-50 transition">
                    <td className="px-4 py-4 w-10">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(t.id)}
                        onChange={() => toggleSelect(t.id)}
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                    </td>
                    <td className="px-2 py-4 font-semibold text-slate-900">
                      {t.so_phieu != null ? `#${t.so_phieu}` : <span className="text-amber-500 font-medium">(chờ duyệt)</span>}
                    </td>
                    <td className="px-4 py-4">{formatDate(t.ngay_mua)}</td>
                    <td className="px-4 py-4 min-w-[200px] whitespace-normal break-words font-medium text-slate-800" title={t.ten_khach_hang}>{t.ten_khach_hang}</td>
                    <td className="px-4 py-4 text-slate-500">{t.nguoi_dang_ky || "-"}</td>
                    <td className="px-4 py-4 max-w-[120px] whitespace-normal break-words font-medium" title={t.model_name}>{t.model_name}</td>
                    <td className="px-4 py-4">{t.serial || "-"}</td>
                    <td className="sticky right-0 z-10 bg-white px-4 py-4 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)] transition group-hover:bg-slate-50">
                      {renderActions(t)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* MOBILE: danh sách dạng thẻ (ẩn ở màn rộng, bảng ở trên ẩn ở màn hẹp) */}
        <div className="md:hidden flex-1">
          {loading ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500">Đang tải dữ liệu...</div>
          ) : tickets.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500">
              {search.trim() ? `Không tìm thấy phiếu khớp "${search.trim()}".` : "Không có phiếu nào ở mục này."}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tickets.map((t) => (
                <li key={t.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-lg font-bold text-slate-900">
                      {t.so_phieu != null ? `#${t.so_phieu}` : <span className="text-base font-medium text-amber-500">(chờ duyệt)</span>}
                    </span>
                    {statusBadge(t.trang_thai)}
                  </div>
                  <div className="mt-1.5 break-words font-medium text-slate-800">{t.ten_khach_hang}</div>
                  <div className="mt-0.5 break-words text-xs text-slate-500">
                    {t.model_name}{t.serial ? ` · ${t.serial}` : ""}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="min-w-0 truncate text-xs text-slate-400">
                      {t.nguoi_dang_ky ? `${t.nguoi_dang_ky} · ` : ""}{formatDate(t.ngay_mua)}
                    </span>
                    {renderMobileActions(t)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Phân trang (hiện khi tổng số phiếu vượt quá 1 trang) */}
        {totalItems > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            <span>
              Hiển thị <b>{(page - 1) * PAGE_SIZE + 1}</b>–<b>{Math.min(page * PAGE_SIZE, totalItems)}</b> / <b>{totalItems}</b> phiếu
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Trước
              </button>
              <span className="px-2 text-xs font-semibold text-slate-700">
                Trang {page} / {Math.ceil(totalItems / PAGE_SIZE)}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(Math.ceil(totalItems / PAGE_SIZE), p + 1))}
                disabled={page >= Math.ceil(totalItems / PAGE_SIZE) || loading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                Sau <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {editId !== null && (
        <EditTicketModal
          ticketId={editId}
          onClose={() => setEditId(null)}
          onSaved={() => {
            setEditId(null);
            fetchTickets();
          }}
        />
      )}

      {showImport && (
        <ImportTicketsModal onClose={() => setShowImport(false)} onImported={fetchTickets} />
      )}

      {markModalTickets && markModalTickets.length > 0 && (
        <MarkPrintedModal
          title={
            markModalTickets.length === 1
              ? `Xác nhận đã in phiếu #${markModalTickets[0].so_phieu}`
              : `Xác nhận đã in ${markModalTickets.length} phiếu`
          }
          subtitle={
            markModalTickets.length === 1
              ? `${markModalTickets[0].ten_khach_hang} · ${markModalTickets[0].model_name}`
              : Array.from(new Set(markModalTickets.map((t) => t.ten_khach_hang))).slice(0, 2).join(", ")
          }
          suggestedNames={markModalTickets.map((t) => t.nguoi_dang_ky)}
          onClose={() => setMarkModalTickets(null)}
          onConfirm={handleConfirmMarkPrinted}
        />
      )}
    </div>
  );
}
