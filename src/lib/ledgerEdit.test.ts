import { describe, expect, it } from "vitest";
import { debtLines, summarizeDebt } from "./domain";
import { defaultDue, emptyInvoiceForm, newInvoiceRow } from "./ledgerEdit";
import { parseMoney } from "./format";
import type { Invoice } from "./types";
import { validateLedger, validateRevenue } from "./ledger";

const form = { ...emptyInvoiceForm("2026-12-23"), invoice_no: "HD-1", period: "2026-11", amount: "1,000,000", due_on: "2026-12-15" };

describe("thêm hóa đơn tay", () => {
  it("hạn mặc định là ngày 15 tháng sau, qua năm vẫn đúng", () => {
    expect(defaultDue("2026-11")).toBe("2026-12-15");
    expect(defaultDue("2026-12")).toBe("2027-01-15");
    expect(defaultDue("2026-13")).toBe("");
  });
  it("đọc số tiền đúng, từ chối chuỗi lạ", () => {
    expect(parseMoney("1,000,000")).toBe(1000000);
    expect(parseMoney("1.000.000đ")).toBe(1000000);
    expect(parseMoney("15tr")).toBeNaN();
  });
  it("bắt buộc chọn gian hàng", () => {
    expect(newInvoiceRow("", form)).toEqual({ error: "Chọn gian hàng." });
  });
  it("hóa đơn mới vào tuổi nợ và công nợ đúng gian hàng", () => {
    const res = newInvoiceRow("t1", form);
    if ("error" in res) throw new Error(res.error);
    expect(res.row).toMatchObject({ tenant_id: "t1", direction: "thu", amount: 1000000, paid_amount: 0 });
    const lines = debtLines([{ ...res.row, id: "i1" } as Invoice], [], new Date("2026-12-23T00:00:00Z"));
    expect(summarizeDebt(lines)).toMatchObject({ total: 1000000, overdue: 1000000, buckets: [1000000, 0, 0, 0, 0] });
    expect(lines[0].tenant_id).toBe("t1");
  });
});

describe("nhập file đọc đúng số tiền", () => {
  const tenants = [{ id: "t1", code: "A", name: "Gian A", legal_name: null, liquidated: false, notes: null }];
  const row = (amount: unknown) => ({ "Gian hàng": "Gian A", "Số hóa đơn": "HD-1", "Kỳ": "2026-11", "Loại phí": "Tiền thuê", "Số tiền gồm VAT": amount, "Hạn thanh toán": "15/12/2026" });
  it("'1,000,000' là một triệu, chuỗi lạ bị báo lỗi", () => {
    expect(validateLedger([row("1,000,000")], tenants).ok[0].amount).toBe(1000000);
    expect(validateLedger([row(1000000)], tenants).ok[0].amount).toBe(1000000);
    expect(validateLedger([row("15tr")], tenants).errors).toHaveLength(1);
    expect(validateRevenue([{ "Gian hàng": "Gian A", "Kỳ": "2026-11", "Doanh thu chưa VAT": "25,000,000" }], tenants).ok[0].amount).toBe(25000000);
  });
});
