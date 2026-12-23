import type { FeeType, Tenant } from "./types";
import { parseMoney } from "./format";

export const strip = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
const key = (s: string): string => strip(String(s)).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export const LEDGER_COLS = [
  "Gian hàng", "Số hóa đơn", "Kỳ", "Loại phí", "Chiều thu / trả", "Số tiền gồm VAT", "Ngày xuất", "Hạn thanh toán", "Đã thu", "Ngày thu", "Ghi chú",
];
export const REVENUE_COLS = ["Gian hàng", "Kỳ", "Doanh thu chưa VAT"];

const ALIAS: Record<string, string> = {
  gian_hang: "tenant", ten_gian_hang: "tenant", cua_hang: "tenant",
  so_hoa_don: "invoice_no", hoa_don: "invoice_no", so_hd: "invoice_no",
  ky: "period", thang: "period", ky_thanh_toan: "period",
  loai_phi: "fee", khoan_phi: "fee",
  chieu_thu_tra: "direction", chieu: "direction",
  so_tien_gom_vat: "amount", so_tien: "amount", gia_tri: "amount", tong_tien: "amount",
  ngay_xuat: "issued", ngay_xuat_hd: "issued",
  han_thanh_toan: "due", han_tt: "due", ngay_den_han: "due",
  da_thu: "paid", so_tien_da_thu: "paid",
  ngay_thu: "paid_on",
  ghi_chu: "note",
  doanh_thu_chua_vat: "revenue", doanh_thu: "revenue",
};

export function mapRow(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const a = ALIAS[key(k)];
    if (a) out[a] = v;
  }
  return out;
}

const FEE_MAP: [RegExp, FeeType][] = [
  [/^(tien_?thue|thue|rent|phi_thue)$/, "rent"],
  [/^(phi_?dich_?vu|dich_vu|service)$/, "service"],
  [/^(phi_?nhan_?su|nhan_su|phi_?tu_?van|tu_van|staff)$/, "staff"],
  [/^(thue_?kho|kho|storage)$/, "storage"],
  [/^(dien_?nuoc|dien|nuoc|tien_?ich|phi_?tien_?ich|utility)$/, "utility"],
  [/^(khac|other)$/, "other"],
];

export function parseFee(s: unknown): FeeType | "penalty" | null {
  const k = key(String(s ?? ""));
  if (!k) return null;
  if (/^(phat|tien_phat|penalty)$/.test(k)) return "penalty";
  for (const [re, t] of FEE_MAP) if (re.test(k)) return t;
  return null;
}

export function parsePeriod(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}`;
  const s = String(v ?? "").trim();
  let m = /^(\d{4})[-/](\d{1,2})$/.exec(s);
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2].padStart(2, "0")}` : null;
  m = /^[Tt]?(\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) return +m[1] >= 1 && +m[1] <= 12 ? `${m[2]}-${m[1].padStart(2, "0")}` : null;
  m = /^(\d{4})-(\d{2})-\d{2}/.exec(s);
  if (m) return `${m[1]}-${m[2]}`;
  m = /^\d{1,2}[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return `${m[2]}-${m[1].padStart(2, "0")}`;
  return null;
}

export function parseAnyDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    // read-excel-file trả Date theo UTC
    return v.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const d = +m[1], mo = +m[2], y = +m[3];
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() === mo - 1 && t.getUTCDate() === d) return t.toISOString().slice(0, 10);
  }
  return null;
}

export function findTenant(tenants: Tenant[], name: unknown): Tenant | null {
  const k = strip(String(name ?? ""));
  if (!k) return null;
  const exact = tenants.filter((t) => strip(t.name) === k || strip(t.code) === k || (t.legal_name && strip(t.legal_name) === k));
  if (exact.length === 1) return exact[0];
  const part = tenants.filter((t) => strip(t.name).startsWith(k) || k.startsWith(strip(t.name)));
  return part.length === 1 ? part[0] : null;
}

export interface LedgerRow {
  tenant_id: string;
  tenant_name: string;
  invoice_no: string;
  period: string;
  fee_type: FeeType;
  direction: "thu" | "tra";
  amount: number;
  issued_on: string | null;
  due_on: string;
  paid_amount: number;
  paid_on: string | null;
  note: string | null;
}
export interface RowError { line: number; msg: string }

export function validateLedger(rows: Record<string, unknown>[], tenants: Tenant[]): { ok: LedgerRow[]; errors: RowError[] } {
  const ok: LedgerRow[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const line = i + 2; // dòng 1 là tiêu đề
    const r = mapRow(raw);
    if (Object.values(r).every((v) => v === "" || v == null)) return;
    const tn = findTenant(tenants, r.tenant);
    if (!tn) return void errors.push({ line, msg: `Không nhận ra gian hàng "${String(r.tenant ?? "")}"` });
    const fee = parseFee(r.fee);
    if (fee === "penalty") return void errors.push({ line, msg: "Phạt lấy từ biên bản, không nhập trong sổ công nợ (tránh tính hai lần)" });
    if (!fee) return void errors.push({ line, msg: `Loại phí "${String(r.fee ?? "")}" không hợp lệ (tiền thuê, phí dịch vụ, phí nhân sự, thuê kho, điện nước, khác)` });
    const invoice_no = String(r.invoice_no ?? "").trim();
    if (!invoice_no) return void errors.push({ line, msg: "Thiếu số hóa đơn" });
    const period = parsePeriod(r.period);
    if (!period) return void errors.push({ line, msg: `Kỳ "${String(r.period ?? "")}" sai định dạng (dùng 2026-10 hoặc 10/2026)` });
    const amount = parseMoney(r.amount as string | number);
    if (!isFinite(amount) || amount === 0) return void errors.push({ line, msg: "Số tiền không hợp lệ" });
    const due_on = parseAnyDate(r.due);
    if (!due_on) return void errors.push({ line, msg: "Thiếu hoặc sai hạn thanh toán (dd/mm/yyyy)" });
    const dirRaw = key(String(r.direction ?? "thu"));
    const direction: "thu" | "tra" = dirRaw === "tra" ? "tra" : "thu";
    const paid = r.paid == null || r.paid === "" ? 0 : parseMoney(r.paid as string | number);
    if (!isFinite(paid) || paid < 0) return void errors.push({ line, msg: "Số tiền đã thu không hợp lệ" });
    if (paid > Math.abs(amount)) return void errors.push({ line, msg: "Đã thu lớn hơn số tiền hóa đơn" });
    const dupe = `${tn.id}|${invoice_no}|${fee}`;
    if (seen.has(dupe)) return void errors.push({ line, msg: `Trùng hóa đơn ${invoice_no} (${fee}) ở dòng trên` });
    seen.add(dupe);
    ok.push({
      tenant_id: tn.id, tenant_name: tn.name, invoice_no, period, fee_type: fee, direction, amount: Math.abs(amount),
      issued_on: parseAnyDate(r.issued), due_on, paid_amount: paid, paid_on: parseAnyDate(r.paid_on), note: r.note ? String(r.note) : null,
    });
  });
  return { ok, errors };
}

export interface RevenueRow { tenant_id: string; tenant_name: string; period: string; amount: number }
export function validateRevenue(rows: Record<string, unknown>[], tenants: Tenant[]): { ok: RevenueRow[]; errors: RowError[] } {
  const ok: RevenueRow[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const line = i + 2;
    const r = mapRow(raw);
    if (Object.values(r).every((v) => v === "" || v == null)) return;
    const tn = findTenant(tenants, r.tenant);
    if (!tn) return void errors.push({ line, msg: `Không nhận ra gian hàng "${String(r.tenant ?? "")}"` });
    const period = parsePeriod(r.period);
    if (!period) return void errors.push({ line, msg: `Kỳ "${String(r.period ?? "")}" sai định dạng` });
    const amount = parseMoney(r.revenue as string | number);
    if (!isFinite(amount) || amount < 0) return void errors.push({ line, msg: "Doanh thu không hợp lệ" });
    const dupe = `${tn.id}|${period}`;
    if (seen.has(dupe)) return void errors.push({ line, msg: `Trùng kỳ ${period} của ${tn.name}` });
    seen.add(dupe);
    ok.push({ tenant_id: tn.id, tenant_name: tn.name, period, amount });
  });
  return { ok, errors };
}

export const ledgerTemplateCsv = (): string =>
  "﻿" + LEDGER_COLS.join(",") + "\n" +
  `Tên gian hàng,HD-0001,2026-10,Tiền thuê,Thu,1000000,2026-11-05,2026-11-15,0,,\n` +
  `Tên gian hàng,HD-0002,2026-10,Phí dịch vụ,Thu,500000,2026-11-05,2026-11-15,500000,2026-11-12,\n`;
export const revenueTemplateCsv = (): string =>
  "﻿" + REVENUE_COLS.join(",") + "\n" + "Tên gian hàng,2026-10,10000000\n";
