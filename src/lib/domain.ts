import type { Data, Invoice, Penalty, Tenant, Term } from "./types";
import { fmtDate, tr, vnd } from "./format";

const DAY = 864e5;
export const toDate = (s: string): Date => new Date(s.slice(0, 10) + "T00:00:00Z");
export const daysBetween = (a: Date, b: Date): number => Math.round((a.getTime() - b.getTime()) / DAY);
export const todayUTC = (): Date => {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
};
export const iso = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * DAY);

// ---------------------------------------------------------------- điều khoản
export const termsOf = (terms: Term[], tenantId: string): Term[] =>
  terms.filter((t) => t.tenant_id === tenantId).sort((a, b) => a.effective_from.localeCompare(b.effective_from));

export function termAt(terms: Term[], date: Date): Term | undefined {
  const d = iso(date);
  const hit = terms.filter((t) => t.effective_from <= d && d <= t.effective_to);
  return hit.sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
}

export function latestTerm(terms: Term[]): Term | undefined {
  return [...terms].sort((a, b) => b.effective_to.localeCompare(a.effective_to) || b.effective_from.localeCompare(a.effective_from))[0];
}

/** Dòng đang hiệu lực hôm nay, nếu không có thì dòng cuối cùng đã biết */
export const activeOrLatest = (terms: Term[], today: Date): Term | undefined => termAt(terms, today) ?? latestTerm(terms);

export const mgfMonthly = (t: Term): number => (t.mgf_unit === "fixed" ? t.mgf_amount : t.mgf_amount * t.area);
export const svcMonthly = (t: Term): number | null =>
  t.svc_amount == null ? null : t.svc_unit === "fixed" ? t.svc_amount : t.svc_amount * t.area;
/** Phải thu tối thiểu mỗi tháng (hoặc mỗi kỳ), chưa gồm VAT, khi MGF đã áp dụng */
export const minBill = (t: Term): number => mgfMonthly(t) + (svcMonthly(t) ?? 0) + t.staff_fee + t.storage_fee;
/** VAT theo hóa đơn đã xuất: tiền thuê và thuê kho 10%, phí dịch vụ và phí tư vấn 8%. Làm tròn đến đồng, như hóa đơn. */
export const VAT_RATE = 0.1;
export const VAT_RATE_SERVICE = 0.08;
export const vatOf = (net: number, rate: number = VAT_RATE): number => Math.round(net * rate);

const withVat = (net: number, rate: number = VAT_RATE): number => net + vatOf(net, rate);
/** Phải thu tối thiểu mỗi tháng, đã gồm VAT (thuê và kho 10%, dịch vụ và tư vấn 8%). VAT tính riêng từng khoản rồi cộng, để các cột cộng ra đúng tổng. */
export function minBillGross(t: Term): { rent: number; svc: number | null; other: number; total: number } {
  const s = svcMonthly(t);
  const rent = withVat(mgfMonthly(t));
  const svc = s == null ? null : withVat(s, VAT_RATE_SERVICE);
  const other = withVat(t.staff_fee, VAT_RATE_SERVICE) + withVat(t.storage_fee);
  return { rent, svc, other, total: rent + (svc ?? 0) + other };
}

/** Số ngày còn lại để coi là "sắp hết hạn" (khớp ngưỡng 180 ngày ở trang Hôm nay). */
export const SOON_DAYS = 180;
export type TenantBucket = "liquidated" | "expired" | "soon" | "active" | "none";
/** Phân loại gian hàng để lọc: đã thanh lý, quá hạn, sắp hết hạn, còn hạn, chưa có điều khoản. */
export function tenantBucket(tenant: Tenant, cs: ContractStatus): TenantBucket {
  if (tenant.liquidated) return "liquidated";
  if (cs.state === "expired") return "expired";
  if (cs.state === "none" || cs.daysLeft == null) return "none";
  return cs.daysLeft <= SOON_DAYS ? "soon" : "active";
}

export const coverMonths = (t: Term): number | null => {
  const m = minBill(t);
  return m > 0 ? t.deposit_amount / m : null;
};

export type ContractState = "active" | "expired" | "liquidated" | "none";
export interface ContractStatus {
  state: ContractState;
  end: string | null;
  daysLeft: number | null; // âm = đã hết
}
export function contractStatus(tenant: Tenant, terms: Term[], today: Date): ContractStatus {
  if (tenant.liquidated) return { state: "liquidated", end: latestTerm(terms)?.effective_to ?? null, daysLeft: null };
  const l = latestTerm(terms);
  if (!l) return { state: "none", end: null, daysLeft: null };
  const left = daysBetween(toDate(l.effective_to), today);
  return { state: left < 0 ? "expired" : "active", end: l.effective_to, daysLeft: left };
}

// ---------------------------------------------------------------- tính tiền thuê
/** Tăng trưởng doanh thu so với cùng tháng năm trước, tính bằng %. null nếu thiếu số cùng kỳ. */
export function growthPct(revenue: number, prev: number | null | undefined): number | null {
  if (prev == null || !(prev > 0)) return null;
  return ((revenue - prev) / prev) * 100;
}

/**
 * Tỷ lệ chia sẻ doanh thu của một tháng.
 * Ưu tiên: bậc theo doanh thu tháng (tiers) → bậc theo tăng trưởng so cùng kỳ (growth_tiers) → pct cố định.
 * growth_tiers: [[tăng trưởng tối thiểu %, tỷ lệ %], ...] xếp giảm dần; so sánh bằng nhân chéo để không dính sai số số thực.
 */
export function shareRate(t: Term, period: string, revenue: number, prevRevenue?: number | null): number {
  const tiers = t.tiers?.[period];
  if (tiers) {
    const hit = tiers.find(([th]) => revenue >= th);
    if (hit) return hit[1];
  }
  if (t.growth_tiers && prevRevenue != null && prevRevenue > 0) {
    const hit = t.growth_tiers.find(([min]) => (revenue - prevRevenue) * 100 >= min * prevRevenue);
    if (hit) return hit[1];
  }
  return t.pct;
}

/** Kỳ cùng tháng năm trước: "2026-07" → "2025-07" */
export const prevYearPeriod = (period: string): string => `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`;

export type MgfStatus = "waived" | "partial" | "applies";
export function mgfStatus(t: Term, period: string): MgfStatus {
  if (!t.mgf_waive_to) return "applies";
  const [y, m] = period.split("-").map(Number);
  const start = iso(new Date(Date.UTC(y, m - 1, 1)));
  const end = iso(new Date(Date.UTC(y, m, 0)));
  if (t.mgf_waive_to >= end) return "waived";
  if (t.mgf_waive_to >= start) return "partial";
  return "applies";
}

export interface Expected {
  rate: number;
  share: number;
  status: MgfStatus;
  rent: number;
  service: number;
  staff: number;
  storage: number;
  total: number; // chưa VAT
  svcUnknown: boolean;
  growth: number | null; // % tăng trưởng so cùng kỳ, chỉ khi hợp đồng dùng bậc tăng trưởng
  needsPrev: boolean; // hợp đồng dùng bậc tăng trưởng nhưng thiếu doanh thu cùng kỳ năm trước
}
export function expectedFee(t: Term, period: string, revenue: number, prevRevenue?: number | null): Expected {
  const rate = shareRate(t, period, revenue, prevRevenue);
  const usesGrowth = Boolean(t.growth_tiers) && !t.tiers?.[period];
  const share = (revenue * rate) / 100;
  const status = mgfStatus(t, period);
  const mgf = mgfMonthly(t);
  let rent: number;
  if (t.price_structure === "pct") rent = share;
  else if (t.price_structure === "fixed") rent = status === "waived" ? 0 : mgf;
  else rent = status === "waived" ? share : Math.max(mgf, share);
  const service = (svcMonthly(t) ?? 0) + (revenue * t.svc_pct) / 100;
  return {
    rate, share, status, rent, service, staff: t.staff_fee, storage: t.storage_fee,
    total: rent + service + t.staff_fee + t.storage_fee, svcUnknown: t.svc_amount == null,
    growth: usesGrowth ? growthPct(revenue, prevRevenue) : null,
    needsPrev: usesGrowth && !(prevRevenue != null && prevRevenue > 0),
  };
}

/** Kết quả tính thử đã gồm VAT (thuê và kho 10%, dịch vụ và tư vấn 8%), VAT tính riêng từng khoản rồi cộng. */
export function expectedGross(e: Expected): { rent: number; service: number; staff: number; storage: number; total: number } {
  const rent = withVat(e.rent), service = withVat(e.service, VAT_RATE_SERVICE), staff = withVat(e.staff, VAT_RATE_SERVICE), storage = withVat(e.storage);
  return { rent, service, staff, storage, total: rent + service + staff + storage };
}

// ---------------------------------------------------------------- công nợ
export const BUCKETS = [
  { key: "b0", label: "0–15 ngày", min: 1, max: 15 },
  { key: "b1", label: "16–30 ngày", min: 16, max: 30 },
  { key: "b2", label: "31–60 ngày", min: 31, max: 60 },
  { key: "b3", label: "61–90 ngày", min: 61, max: 90 },
  { key: "b4", label: "trên 90 ngày", min: 91, max: Infinity },
] as const;

export interface DebtLine {
  tenant_id: string;
  kind: "invoice" | "penalty";
  label: string;
  open: number; // còn phải thu, gồm VAT
  due_on: string;
  overdue: number; // số ngày quá hạn, <= 0 là chưa đến hạn
  refId: string;
}

/** Hạn thanh toán mặc định của phạt: ngày 15 của tháng sau tháng phát sinh */
export function penaltyDue(p: Penalty): string {
  if (p.due_on) return p.due_on;
  const d = new Date(p.occurred_at);
  return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 15)));
}

const FEE_LABEL: Record<string, string> = {
  rent: "Tiền thuê", service: "Phí dịch vụ", staff: "Phí nhân sự", storage: "Thuê kho", utility: "Điện nước", other: "Khác",
};
export const feeLabel = (k: string): string => FEE_LABEL[k] ?? k;

export function debtLines(invoices: Invoice[], penalties: Penalty[], today: Date): DebtLine[] {
  const out: DebtLine[] = [];
  for (const i of invoices) {
    if (i.direction !== "thu") continue;
    const open = i.amount - i.paid_amount;
    if (open <= 0) continue;
    out.push({ tenant_id: i.tenant_id, kind: "invoice", label: `${feeLabel(i.fee_type)} ${i.period}`, open, due_on: i.due_on, overdue: daysBetween(today, toDate(i.due_on)), refId: i.id });
  }
  for (const p of penalties) {
    if (p.paid || p.amount <= 0) continue;
    const due = penaltyDue(p);
    out.push({ tenant_id: p.tenant_id, kind: "penalty", label: "Phạt " + fmtDate(p.occurred_at), open: p.amount, due_on: due, overdue: daysBetween(today, toDate(due)), refId: p.id });
  }
  return out;
}

export function bucketIndex(overdue: number): number {
  if (overdue <= 0) return -1;
  return BUCKETS.findIndex((b) => overdue >= b.min && overdue <= b.max);
}

export interface TenantDebt {
  total: number;
  overdue: number;
  notDue: number;
  maxOverdue: number;
  buckets: number[];
}
export function summarizeDebt(lines: DebtLine[]): TenantDebt {
  const r: TenantDebt = { total: 0, overdue: 0, notDue: 0, maxOverdue: 0, buckets: BUCKETS.map(() => 0) };
  for (const l of lines) {
    r.total += l.open;
    const b = bucketIndex(l.overdue);
    if (b < 0) r.notDue += l.open;
    else {
      r.overdue += l.open;
      r.buckets[b] += l.open;
      r.maxOverdue = Math.max(r.maxOverdue, l.overdue);
    }
  }
  return r;
}

/**
 * Lãi chậm trả = còn nợ × lãi suất ngày × max(0, số ngày quá hạn − ân hạn).
 * Quy ước đã chốt: lãi chỉ bắt đầu tính sau khi hết ân hạn, ngày trong ân hạn không tính.
 */
export function lateInterest(lines: DebtLine[], t: Term | undefined): number {
  if (!t) return 0;
  const rate = t.late_interest_pct / 100;
  let sum = 0;
  for (const l of lines) {
    if (l.overdue <= 0) continue;
    sum += l.open * rate * Math.max(0, l.overdue - t.grace_days);
  }
  return sum;
}

// ---------------------------------------------------------------- lệch chuẩn
export interface Deviation { what: string; val: string; std: string }
export function deviations(t: Term): Deviation[] {
  const r: Deviation[] = [];
  if (t.mgf_unit === "fixed") r.push({ what: "tiền thuê tối thiểu", val: `cố định ${vnd(t.mgf_amount)} đ/tháng`, std: "MGF × m²" });
  if (t.mgf_waive_to) r.push({ what: "miễn MGF", val: `đến ${fmtDate(t.mgf_waive_to)}`, std: "không miễn" });
  if (t.tiers) r.push({ what: "chia sẻ doanh thu", val: "theo bậc từng tháng", std: "một tỷ lệ cố định" });
  if (t.price_structure !== "max") r.push({ what: "cấu trúc giá", val: t.price_structure === "fixed" ? "cố định" : "chỉ % doanh thu", std: "max(MGF; % doanh thu)" });
  if (t.svc_amount === 0) r.push({ what: "phí dịch vụ", val: "không có", std: "có phí dịch vụ" });
  if (t.svc_amount != null && t.svc_amount > 0 && t.svc_unit === "fixed") r.push({ what: "phí dịch vụ", val: `cố định ${vnd(t.svc_amount)} đ/tháng`, std: "theo m²" });
  if (t.svc_pct > 0) r.push({ what: "phí dịch vụ", val: `cộng ${t.svc_pct}% doanh thu`, std: "chỉ theo m²" });
  if (t.staff_fee > 0) r.push({ what: "phí nhân sự / tư vấn", val: `${vnd(t.staff_fee)} đ/tháng`, std: "không có" });
  if (t.storage_fee > 0) r.push({ what: "thuê kho", val: `${vnd(t.storage_fee)} đ/tháng`, std: "không có" });
  if (Math.abs(t.deposit_months - 3) > 0.01) r.push({ what: "tiền cọc", val: `${String(Math.round(t.deposit_months * 100) / 100).replace(".", ",")} × MGF`, std: "3 × MGF" });
  if (t.grace_days !== 15) r.push({ what: "ân hạn thanh toán", val: `${t.grace_days} ngày`, std: "15 ngày" });
  if (Math.abs(t.late_interest_pct - 0.05) > 1e-9) r.push({ what: "lãi chậm trả", val: `${String(t.late_interest_pct).replace(".", ",")}%/ngày`, std: "0,05%/ngày" });
  if (t.revenue_source !== "pos") r.push({ what: "nguồn doanh thu", val: t.revenue_source, std: "POS gian hàng" });
  if (t.early_termination !== "lwv") r.push({ what: "chấm dứt trước hạn", val: t.early_termination, std: "Thủy cung đơn phương, giữ cọc" });
  if (t.period_days) r.push({ what: "kỳ quyết toán", val: `${t.period_days} ngày`, std: "theo tháng" });
  return r;
}

// ---------------------------------------------------------------- cảnh báo
export type Sev = "red" | "amber" | "gray";
export interface Alert {
  sev: Sev;
  what: string;
  who: string;
  why: string;
  when: string;
  tag: "Hợp đồng" | "Phí" | "Cọc" | "Nợ" | "Phạt" | "Dữ liệu";
  tenantId?: string;
}
const SEV_ORDER: Record<Sev, number> = { red: 0, amber: 1, gray: 2 };

export function buildAlerts(data: Data, today: Date): Alert[] {
  const out: Alert[] = [];
  const lines = debtLines(data.invoices, data.penalties, today);
  const loaded = data.invoices.length > 0;

  for (const tn of data.tenants) {
    const ts = termsOf(data.terms, tn.id);
    const cs = contractStatus(tn, ts, today);
    const cur = activeOrLatest(ts, today);
    if (tn.liquidated || !cur) continue;

    if (cs.state === "expired" && cs.daysLeft != null) {
      out.push({ sev: "red", what: `Xác nhận ${tn.name} còn thuê hay đã gia hạn`, who: tn.name,
        why: `Điều khoản cuối hết ${fmtDate(cs.end)}, chưa có dòng hiệu lực sau đó. Cọc ${tr(cur.deposit_amount)}`,
        when: `đã hết ${-cs.daysLeft} ngày`, tag: "Hợp đồng", tenantId: tn.id });
    } else if (cs.state === "active" && cs.daysLeft != null && cs.daysLeft <= 180) {
      out.push({ sev: cs.daysLeft <= 60 ? "red" : "amber", what: `Chốt gia hạn hoặc tìm khách mới cho ${tn.name}`, who: tn.name,
        why: `Hợp đồng hết ${fmtDate(cs.end)}`, when: `còn ${cs.daysLeft} ngày`, tag: "Hợp đồng", tenantId: tn.id });
    }

    const wt = ts.find((t) => t.mgf_waive_to && t.mgf_waive_to >= iso(today) && daysBetween(toDate(t.mgf_waive_to), today) <= 14);
    if (wt?.mgf_waive_to) {
      const resume = addDays(toDate(wt.mgf_waive_to), 1);
      out.push({ sev: "amber", what: `Kiểm bảng tính phí khi MGF tính lại: ${tn.name}`, who: tn.name,
        why: `Hết miễn MGF ${fmtDate(wt.mgf_waive_to)}, tiền thuê tối thiểu ${tr(withVat(mgfMonthly(wt)))} (gồm VAT) từ ${fmtDate(iso(resume))}` + (wt.svc_amount == null ? ". Chưa rõ phí dịch vụ" : ""),
        when: `${fmtDate(iso(resume))} (còn ${daysBetween(resume, today)} ngày)`, tag: "Phí", tenantId: tn.id });
    }

    const cov = coverMonths(cur);
    if (cov != null && cov < 1.5) {
      out.push({ sev: "amber", what: `Soát cọc thấp: ${tn.name}`, who: tn.name,
        why: `Cọc ${tr(cur.deposit_amount)} chỉ phủ ${String(Math.round(cov * 100) / 100).replace(".", ",")} tháng phải thu tối thiểu chưa VAT (${tr(minBill(cur))})`, when: "khi gia hạn", tag: "Cọc", tenantId: tn.id });
    }

    const mine = lines.filter((l) => l.tenant_id === tn.id);
    const ds = summarizeDebt(mine);
    if (ds.overdue > 0) {
      const over = ds.overdue > cur.deposit_amount;
      out.push({ sev: ds.maxOverdue > 30 || over ? "red" : "amber",
        what: over ? `Nợ quá hạn vượt cọc: ${tn.name}` : `Nhắc nợ ${tn.name}`, who: tn.name,
        why: `Quá hạn ${tr(ds.overdue)}, lâu nhất ${ds.maxOverdue} ngày` + (over ? `, vượt cọc ${tr(cur.deposit_amount)} ${tr(ds.overdue - cur.deposit_amount)}` : ""),
        when: `${ds.maxOverdue} ngày`, tag: "Nợ", tenantId: tn.id });
    }
  }

  const pend = data.penalties.filter((p) => !p.paid && p.amount > 0);
  if (pend.length) {
    out.push({ sev: "gray", what: `${pend.length} khoản phạt chưa thu`, who: "Nhiều gian hàng", why: `Tổng ${tr(pend.reduce((s, p) => s + p.amount, 0))}, cộng vào công nợ tháng`, when: "hằng tháng", tag: "Phạt" });
  }
  if (!loaded) {
    out.push({ sev: "gray", what: "Nạp sổ công nợ", who: "Tất cả gian hàng", why: "Chưa có sổ nên tuổi nợ, cọc phủ nợ chưa tính được", when: "bất kỳ lúc nào", tag: "Dữ liệu" });
  }
  return out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
}

// ---------------------------------------------------------------- biên bản
/** Số lần đã lập cùng loại cho gian hàng + 1 */
export function nextLevel(penalties: Penalty[], tenantId: string, code: string): number {
  return penalties.filter((p) => p.tenant_id === tenantId && p.violation_code === code).length + 1;
}
