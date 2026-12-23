import { daysBetween, feeLabel, toDate } from "./domain";
import { parseMoney } from "./format";
import type { FeeType, Invoice, Penalty } from "./types";

/** Một dòng sổ công nợ (hóa đơn thu hoặc phạt), kể cả đã thu, để hiện, sửa và đánh dấu. */
export interface LedgerRow {
  key: string;
  kind: "invoice" | "penalty";
  id: string;
  tenant_id: string;
  no: string;
  label: string;
  amount: number;
  paidAmount: number;
  open: number;
  due_on: string;
  paid_on: string | null;
  overdue: number; // > 0: số ngày quá hạn; <= 0: chưa đến hạn
}

const penaltyDueOn = (p: Penalty): string => {
  if (p.due_on) return p.due_on;
  const d = new Date(p.occurred_at);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 15)).toISOString().slice(0, 10);
};

export function ledgerRows(invoices: Invoice[], penalties: Penalty[], today: Date): LedgerRow[] {
  const rows: LedgerRow[] = [];
  for (const i of invoices) {
    if (i.direction !== "thu") continue;
    rows.push({
      key: "i" + i.id, kind: "invoice", id: i.id, tenant_id: i.tenant_id, no: i.invoice_no.replace(/^.*\//, ""),
      label: `${feeLabel(i.fee_type)} ${i.period}`, amount: i.amount, paidAmount: i.paid_amount, open: Math.max(0, i.amount - i.paid_amount),
      due_on: i.due_on, paid_on: i.paid_on, overdue: daysBetween(today, toDate(i.due_on)),
    });
  }
  for (const p of penalties) {
    if (p.amount <= 0) continue;
    const due = penaltyDueOn(p);
    rows.push({
      key: "p" + p.id, kind: "penalty", id: p.id, tenant_id: p.tenant_id, no: "",
      label: "Phạt " + p.occurred_at.slice(0, 10).split("-").reverse().join("/"), amount: p.amount, paidAmount: p.paid ? p.amount : 0,
      open: p.paid ? 0 : p.amount, due_on: due, paid_on: p.paid_on, overdue: daysBetween(today, toDate(due)),
    });
  }
  return rows.sort((a, b) => a.due_on.localeCompare(b.due_on) || a.no.localeCompare(b.no));
}

/** Đánh dấu thanh toán đủ: hóa đơn ghi đã thu bằng đúng số tiền hóa đơn, phạt ghi paid. */
export const settleInvoicePatch = (i: Pick<Invoice, "amount">, paidOn: string) => ({ paid_amount: i.amount, paid_on: paidOn });
export const settlePenaltyPatch = (paidOn: string) => ({ paid: true, paid_on: paidOn });
export const unsettleInvoicePatch = () => ({ paid_amount: 0, paid_on: null as string | null });
export const unsettlePenaltyPatch = () => ({ paid: false, paid_on: null as string | null });

export interface InvoiceForm {
  invoice_no: string; period: string; fee_type: FeeType; amount: string; issued_on: string; due_on: string;
  paid_amount: string; paid_on: string; note: string;
}

export const FEE_TYPES: FeeType[] = ["rent", "service", "staff", "storage", "utility", "other"];

const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

/** Kiểm tra form sửa hóa đơn; trả về bản vá gửi lên Supabase hoặc câu báo lỗi. */
export function validateInvoiceForm(f: InvoiceForm): { patch: Partial<Invoice> } | { error: string } {
  const amount = parseMoney(f.amount);
  const paid = f.paid_amount.trim() === "" ? 0 : parseMoney(f.paid_amount);
  if (!f.invoice_no.trim()) return { error: "Thiếu số hóa đơn." };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(f.period)) return { error: "Kỳ phải dạng YYYY-MM, ví dụ 2026-11." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Số tiền (gồm VAT) phải là số lớn hơn 0." };
  if (!Number.isFinite(paid) || paid < 0) return { error: "Số đã thu phải là số từ 0 trở lên." };
  if (paid > amount) return { error: "Số đã thu không được lớn hơn số tiền hóa đơn." };
  if (!isDate(f.due_on)) return { error: "Hạn thanh toán không hợp lệ." };
  if (f.issued_on && !isDate(f.issued_on)) return { error: "Ngày xuất hóa đơn không hợp lệ." };
  if (f.paid_on && !isDate(f.paid_on)) return { error: "Ngày thu không hợp lệ." };
  if (paid > 0 && !f.paid_on) return { error: "Đã thu một phần hoặc đủ thì cần ngày thu." };
  return {
    patch: {
      invoice_no: f.invoice_no.trim(), period: f.period, fee_type: f.fee_type, amount, issued_on: f.issued_on || null, due_on: f.due_on,
      paid_amount: paid, paid_on: paid > 0 ? f.paid_on : null, note: f.note.trim() || null,
    },
  };
}

export const invoiceToForm = (i: Invoice): InvoiceForm => ({
  invoice_no: i.invoice_no, period: i.period, fee_type: i.fee_type, amount: String(i.amount), issued_on: i.issued_on ?? "", due_on: i.due_on,
  paid_amount: String(i.paid_amount), paid_on: i.paid_on ?? "", note: i.note ?? "",
});

export const emptyInvoiceForm = (today: string): InvoiceForm => ({
  invoice_no: "", period: today.slice(0, 7), fee_type: "rent", amount: "", issued_on: today, due_on: defaultDue(today.slice(0, 7)),
  paid_amount: "", paid_on: "", note: "",
});

/** Hạn mặc định: ngày 15 của tháng sau kỳ. Trả chuỗi rỗng nếu kỳ chưa hợp lệ. */
export function defaultDue(period: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return "";
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 15)).toISOString().slice(0, 10);
}

/** Hóa đơn phải thu mới nhập tay. */
export function newInvoiceRow(tenantId: string, f: InvoiceForm): { row: Partial<Invoice> } | { error: string } {
  if (!tenantId) return { error: "Chọn gian hàng." };
  const res = validateInvoiceForm(f);
  return "error" in res ? res : { row: { ...res.patch, tenant_id: tenantId, direction: "thu" } };
}
