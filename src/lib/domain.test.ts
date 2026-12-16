import { describe, expect, it } from "vitest";
import type { Data, Penalty, Tenant, Term } from "./types";
import {
  buildAlerts, contractStatus, coverMonths, debtLines, expectedFee, lateInterest, growthPct, shareRate, minBill, mgfStatus, nextLevel, summarizeDebt, termAt, toDate,
} from "./domain";
import { parseNum, parseDate } from "./format";
import { findTenant, parseFee, parsePeriod, validateLedger } from "./ledger";

const base = (o: Partial<Term>): Term => ({
  id: "t", tenant_id: "a", kind: "contract", label: "", effective_from: "2026-01-01", effective_to: "2026-12-31", area: 10, area_note: null,
  price_structure: "max", mgf_amount: 1_000_000, mgf_unit: "per_m2", pct: 20, tiers: null, growth_tiers: null, svc_amount: 100_000, svc_unit: "per_m2", svc_pct: 0,
  staff_fee: 0, storage_fee: 0, deposit_amount: 30_000_000, deposit_months: 3, mgf_waive_to: null, grace_days: 15, late_interest_pct: 0.05,
  revenue_source: "pos", early_termination: "lwv", period_days: null, note: null, source_file: null, confirm_items: [], ...o,
});
const tenant = (o: Partial<Tenant> = {}): Tenant => ({ id: "a", code: "a", name: "A", legal_name: null, liquidated: false, notes: null, ...o });
const TODAY = toDate("2026-11-27");

describe("điều khoản", () => {
  it("MGF theo m² và cố định", () => {
    expect(minBill(base({}))).toBe(10_000_000 + 1_000_000);
    expect(minBill(base({ mgf_unit: "fixed", mgf_amount: 14_000_000, svc_amount: 4_700_000, svc_unit: "fixed" }))).toBe(18_700_000);
  });
  it("cọc phủ số tháng", () => {
    expect(coverMonths(base({ deposit_amount: 11_000_000 }))).toBeCloseTo(1);
  });
  it("chọn dòng hiệu lực theo ngày, phụ lục sau thắng", () => {
    const a = base({ id: "1", effective_from: "2026-01-01", effective_to: "2026-12-31", pct: 18 });
    const b = base({ id: "2", effective_from: "2026-10-01", effective_to: "2027-06-30", pct: 99 });
    expect(termAt([a, b], TODAY)?.id).toBe("2");
    expect(termAt([a, b], toDate("2026-05-01"))?.id).toBe("1");
  });
  it("trạng thái hợp đồng", () => {
    const t = [base({ effective_to: "2026-10-28" })];
    const s = contractStatus(tenant(), t, TODAY);
    expect(s.state).toBe("expired");
    expect(s.daysLeft).toBe(-30);
    expect(contractStatus(tenant(), [base({ effective_to: "2027-03-31" })], TODAY).daysLeft).toBe(124);
    expect(contractStatus(tenant({ liquidated: true }), t, TODAY).state).toBe("liquidated");
  });
});

describe("tiền thuê tính thử", () => {
  const mk = base({
    area: 100, mgf_amount: 500_000, pct: 18, svc_amount: 200_000, svc_pct: 1, storage_fee: 800_000,
    tiers: { "2026-12": [[480_000_000, 14], [380_000_000, 16], [0, 18]] },
  });
  it("bậc doanh thu theo tháng", () => {
    const e = expectedFee(mk, "2026-12", 420_000_000);
    expect(e.rate).toBe(16);
    expect(e.rent).toBe(67_200_000);
    expect(e.service).toBe(20_000_000 + 4_200_000);
    expect(e.total).toBe(67_200_000 + 24_200_000 + 800_000);
    expect(expectedFee(mk, "2026-12", 100_000_000).rate).toBe(18);
    expect(expectedFee(mk, "2026-12", 100_000_000).rent).toBe(50_000_000);
  });
  it("miễn MGF", () => {
    const mc = base({ mgf_unit: "fixed", mgf_amount: 14_000_000, mgf_waive_to: "2026-11-30", pct: 20 });
    expect(mgfStatus(mc, "2026-11")).toBe("waived");
    expect(mgfStatus(mc, "2026-12")).toBe("applies");
    expect(expectedFee(mc, "2026-11", 10_000_000).rent).toBe(2_000_000);
    expect(expectedFee(mc, "2026-12", 10_000_000).rent).toBe(14_000_000);
    expect(mgfStatus(base({ mgf_waive_to: "2026-07-26" }), "2026-07")).toBe("partial");
  });
});

describe("công nợ", () => {
  const inv = (id: string, due: string, amount: number, paid = 0) => ({
    id, tenant_id: "a", invoice_no: id, period: "2026-10", fee_type: "rent" as const, direction: "thu" as const, amount, issued_on: null, due_on: due, paid_amount: paid, paid_on: null, note: null,
  });
  it("tuổi nợ theo khung", () => {
    const lines = debtLines([inv("1", "2026-11-20", 10), inv("2", "2026-10-30", 20), inv("3", "2026-12-15", 5), inv("4", "2026-11-01", 8, 8)], [], TODAY);
    const s = summarizeDebt(lines);
    expect(s.total).toBe(35);
    expect(s.overdue).toBe(30);
    expect(s.notDue).toBe(5);
    expect(s.buckets).toEqual([10, 20, 0, 0, 0]);
    expect(s.maxOverdue).toBe(28);
  });
  it("phạt cộng vào nợ, hạn là ngày 15 tháng sau", () => {
    const p: Penalty = { id: "p", tenant_id: "a", occurred_at: "2026-10-20T10:00:00Z", violation_code: "x", description: null, level: 2, amount: 500_000, due_on: null, paid: false, paid_on: null };
    const lines = debtLines([], [p], TODAY);
    expect(lines[0].due_on).toBe("2026-11-15");
    expect(lines[0].overdue).toBe(12);
  });
  it("lãi chỉ tính sau ân hạn", () => {
    const lines = debtLines([inv("1", "2026-10-28", 10_000_000)], [], TODAY); // quá hạn 30 ngày, ân hạn 15
    expect(lateInterest(lines, base({}))).toBeCloseTo(10_000_000 * 0.0005 * 15);
    const inGrace = debtLines([inv("2", "2026-11-20", 10_000_000)], [], TODAY); // quá hạn 7 ngày, trong ân hạn
    expect(lateInterest(inGrace, base({}))).toBe(0);
    expect(lateInterest(lines, undefined)).toBe(0);
  });
});

describe("cảnh báo", () => {
  const data = (o: Partial<Data>): Data => ({ tenants: [tenant()], terms: [base({})], invoices: [], penalties: [], revenue: [], ...o });
  it("hợp đồng hết hạn, hết hạn sắp tới, miễn MGF sắp hết, chưa có sổ", () => {
    const a1 = buildAlerts(data({ terms: [base({ effective_to: "2026-10-28" })] }), TODAY);
    expect(a1[0].sev).toBe("red");
    expect(a1[0].when).toBe("đã hết 30 ngày");
    const a2 = buildAlerts(data({ terms: [base({ effective_from: "2026-06-01", effective_to: "2027-03-31", mgf_waive_to: "2026-11-30" })] }), TODAY);
    expect(a2.some((x) => x.tag === "Phí")).toBe(true);
    expect(a2.some((x) => x.tag === "Hợp đồng" && x.sev === "amber")).toBe(true);
    expect(a2.some((x) => x.tag === "Dữ liệu")).toBe(true);
  });
  it("cọc thấp và nợ vượt cọc", () => {
    const d = data({
      terms: [base({ effective_from: "2026-06-01", effective_to: "2027-12-31", deposit_amount: 5_000_000 })],
      invoices: [{ id: "i", tenant_id: "a", invoice_no: "i", period: "2026-09", fee_type: "rent", direction: "thu", amount: 9_000_000, issued_on: null, due_on: "2026-10-01", paid_amount: 0, paid_on: null, note: null }],
    });
    const a = buildAlerts(d, TODAY);
    expect(a.some((x) => x.tag === "Cọc")).toBe(true);
    expect(a.find((x) => x.tag === "Nợ")?.sev).toBe("red");
  });
  it("cấp độ biên bản đếm theo loại", () => {
    const p = (code: string): Penalty => ({ id: code + Math.random(), tenant_id: "a", occurred_at: "2026-11-01T00:00:00Z", violation_code: code, description: null, level: 1, amount: 0, due_on: null, paid: false, paid_on: null });
    expect(nextLevel([p("x"), p("x"), p("y")], "a", "x")).toBe(3);
    expect(nextLevel([], "a", "x")).toBe(1);
  });
});

describe("nhập sổ", () => {
  const tenants = [tenant({ id: "1", name: "Gian hàng A", code: "cam" }), tenant({ id: "2", name: "Gian hàng B / Quầy phụ", code: "mc" })];
  it("parse số và ngày kiểu Việt Nam", () => {
    expect(parseNum("1.234.567")).toBe(1234567);
    expect(parseNum("15.000")).toBe(15000);
    expect(parseNum("0,05")).toBeCloseTo(0.05);
    expect(parseNum("1.234,5")).toBeCloseTo(1234.5);
    expect(parseDate("27/11/2026")).toBe("2026-11-27");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parsePeriod("T10/2026")).toBe("2026-10");
    expect(parsePeriod("10/2026")).toBe("2026-10");
    expect(parsePeriod("2026-10")).toBe("2026-10");
    expect(parseFee("Phí dịch vụ")).toBe("service");
    expect(parseFee("Phạt")).toBe("penalty");
  });
  it("nhận gian hàng theo tên không dấu", () => {
    expect(findTenant(tenants, "gian hang a")?.id).toBe("1");
    expect(findTenant(tenants, "gian hang b")?.id).toBe("2");
    expect(findTenant(tenants, "xyz")).toBeNull();
  });
  it("kiểm lỗi từng dòng", () => {
    const rows = [
      { "Gian hàng": "Gian hàng A", "Số hóa đơn": "HD1", "Kỳ": "2026-10", "Loại phí": "Tiền thuê", "Số tiền gồm VAT": "1.000.000", "Hạn thanh toán": "15/11/2026", "Đã thu": "0" },
      { "Gian hàng": "Gian hàng A", "Số hóa đơn": "HD2", "Kỳ": "2026-10", "Loại phí": "Phạt", "Số tiền gồm VAT": "500000", "Hạn thanh toán": "15/11/2026" },
      { "Gian hàng": "Không có", "Số hóa đơn": "HD3", "Kỳ": "2026-10", "Loại phí": "Tiền thuê", "Số tiền gồm VAT": "1", "Hạn thanh toán": "15/11/2026" },
      { "Gian hàng": "Gian hàng A", "Số hóa đơn": "HD1", "Kỳ": "2026-10", "Loại phí": "Tiền thuê", "Số tiền gồm VAT": "1000", "Hạn thanh toán": "15/11/2026" },
      { "Gian hàng": "Gian hàng A", "Số hóa đơn": "HD4", "Kỳ": "2026-10", "Loại phí": "Phí dịch vụ", "Số tiền gồm VAT": "1000", "Hạn thanh toán": "" },
    ];
    const r = validateLedger(rows, tenants);
    expect(r.ok.length).toBe(1);
    expect(r.ok[0].amount).toBe(1_000_000);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
  });
});

describe("chia sẻ doanh thu theo tăng trưởng", () => {
  const g = base({ pct: 18, growth_tiers: [[30, 14], [20, 15], [10, 17], [-1000, 18]] });
  const rate = (rev: number, prev: number | null) => shareRate(g, "2026-08", rev, prev);
  it("ranh giới các bậc", () => {
    expect(rate(109_900_000, 100_000_000)).toBe(18); // 9,9%
    expect(rate(110_000_000, 100_000_000)).toBe(17); // đúng 10%
    expect(rate(119_000_000, 100_000_000)).toBe(17);
    expect(rate(120_000_000, 100_000_000)).toBe(15); // đúng 20%
    expect(rate(130_000_000, 100_000_000)).toBe(14); // đúng 30%
    expect(rate(50_000_000, 100_000_000)).toBe(18); // giảm doanh thu
  });
  it("thiếu doanh thu cùng kỳ thì dùng pct và báo thiếu", () => {
    expect(rate(500, null)).toBe(18);
    expect(expectedFee(g, "2026-08", 500_000_000, null).needsPrev).toBe(true);
    const e = expectedFee(g, "2026-08", 130_000_000, 100_000_000);
    expect(e.needsPrev).toBe(false);
    expect(e.growth).toBeCloseTo(30);
    expect(e.rate).toBe(14);
  });
  it("tăng trưởng", () => {
    expect(growthPct(120, 100)).toBeCloseTo(20);
    expect(growthPct(120, 0)).toBeNull();
  });
});

describe("VAT phải thu tối thiểu (Nagomiya)", () => {
  it("MGF 1.017.600/m2 x 15,35 m2 = 15.620.160, VAT 1.562.016, gồm VAT 17.182.176", async () => {
    const { mgfMonthly, vatOf } = await import("./domain");
    const t = { mgf_amount: 1017600, mgf_unit: "per_m2", area: 15.35 } as never;
    const net = mgfMonthly(t);
    expect(net).toBe(15620160);
    expect(vatOf(net)).toBe(1562016);
    expect(net + vatOf(net)).toBe(17182176);
  });
});

describe("minBillGross: thuê 10%, dịch vụ và tư vấn 8% (theo hóa đơn đã xuất)", () => {
  it("Nagomiya: thuê 17.182.176, dịch vụ 2.952.210 (VAT 8%, khớp HĐ 1180), tổng 20.134.386", async () => {
    const { minBillGross } = await import("./domain");
    const t = { mgf_amount: 1017600, mgf_unit: "per_m2", area: 15.35, svc_amount: 178080, svc_unit: "per_m2", staff_fee: 0, storage_fee: 0 } as never;
    const g = minBillGross(t);
    expect(g.rent).toBe(17182176);
    expect(g.svc).toBe(2952210);
    expect(g.other).toBe(0);
    expect(g.total).toBe(20134386);
  });
  it("Camera On: phí tư vấn 4.500.000 thành 4.860.000 (VAT 8%, khớp HĐ 1183), thiếu phí dịch vụ thì svc = null", async () => {
    const { minBillGross } = await import("./domain");
    const t = { mgf_amount: 14000000, mgf_unit: "fixed", area: 13.25, svc_amount: null, svc_unit: "per_m2", staff_fee: 4500000, storage_fee: 0 } as never;
    const g = minBillGross(t);
    expect(g.svc).toBeNull();
    expect(g.other).toBe(4860000);
    expect(g.total).toBe(15400000 + 4860000);
  });
});

describe("tenantBucket: lọc gian hàng", () => {
  const T = (liquidated: boolean) => ({ id: "t", liquidated }) as never;
  const cs = (state: string, daysLeft: number | null) => ({ state, end: null, daysLeft }) as never;
  it("đã thanh lý ưu tiên trước mọi trạng thái khác", async () => {
    const { tenantBucket } = await import("./domain");
    expect(tenantBucket(T(true), cs("active", 400))).toBe("liquidated");
    expect(tenantBucket(T(true), cs("expired", -10))).toBe("liquidated");
  });
  it("hết hạn, sắp hết hạn (<= 180 ngày), còn hạn, chưa có điều khoản", async () => {
    const { tenantBucket } = await import("./domain");
    expect(tenantBucket(T(false), cs("expired", -1))).toBe("expired");
    expect(tenantBucket(T(false), cs("active", 0))).toBe("soon");
    expect(tenantBucket(T(false), cs("active", 180))).toBe("soon");
    expect(tenantBucket(T(false), cs("active", 181))).toBe("active");
    expect(tenantBucket(T(false), cs("none", null))).toBe("none");
  });
});

describe("expectedGross: tính thử gồm VAT", () => {
  it("Nagomiya: thuê 17.182.176 + dịch vụ 2.952.210 = 20.134.386", async () => {
    const { expectedFee, expectedGross } = await import("./domain");
    const t = { price_structure: "max", mgf_amount: 1017600, mgf_unit: "per_m2", area: 15.35, pct: 22, svc_amount: 178080, svc_unit: "per_m2", svc_pct: 0, staff_fee: 0, storage_fee: 0, mgf_waive_to: null, tiers: null, growth_tiers: null } as never;
    const g = expectedGross(expectedFee(t, "2026-12", 10_000_000, null));
    expect(g.rent).toBe(17182176);
    expect(g.service).toBe(2952210);
    expect(g.total).toBe(20134386);
  });
});

describe("sổ công nợ: đánh dấu đã thanh toán và sửa hóa đơn", () => {
  const today = new Date(Date.UTC(2026, 11, 16));
  const inv = (id: string, tenant: string, amount: number, paid: number, due: string, no = id) => ({
    id, tenant_id: tenant, invoice_no: "1C26TLW/" + no, period: "2026-11", fee_type: "rent" as const, direction: "thu" as const,
    amount, issued_on: "2026-11-30", due_on: due, paid_amount: paid, paid_on: paid ? "2026-12-10" : null, note: null,
  });
  it("đánh dấu thanh toán đủ thì tổng công nợ giảm đúng bằng số còn lại của hóa đơn", async () => {
    const { debtLines, summarizeDebt } = await import("./domain");
    const { settleInvoicePatch } = await import("./ledgerEdit");
    const invs = [inv("a", "t1", 90_639_885, 0, "2026-12-15"), inv("b", "t1", 27_675_764, 0, "2026-12-15"), inv("c", "t2", 5_000_000, 0, "2026-12-30")];
    const before = summarizeDebt(debtLines(invs, [], today));
    expect(before.total).toBe(90_639_885 + 27_675_764 + 5_000_000);
    expect(before.overdue).toBe(90_639_885 + 27_675_764);
    invs[0] = { ...invs[0], ...settleInvoicePatch(invs[0], "2026-12-16") };
    const after = summarizeDebt(debtLines(invs, [], today));
    expect(after.total).toBe(27_675_764 + 5_000_000);
    expect(before.total - after.total).toBe(90_639_885);
  });
  it("tổng công nợ luôn bằng tổng (số tiền − đã thu) của các hóa đơn, kể cả thu một phần", async () => {
    const { debtLines, summarizeDebt } = await import("./domain");
    const invs = [inv("a", "t1", 1_000_000, 400_000, "2026-12-01"), inv("b", "t2", 2_500_000, 2_500_000, "2026-12-01"), inv("c", "t2", 700_000, 0, "2027-01-15")];
    expect(summarizeDebt(debtLines(invs, [], today)).total).toBe(600_000 + 0 + 700_000);
  });
  it("phạt: đánh dấu paid thì bị loại khỏi công nợ", async () => {
    const { debtLines, summarizeDebt } = await import("./domain");
    const { settlePenaltyPatch, ledgerRows } = await import("./ledgerEdit");
    const p = { id: "p1", tenant_id: "t1", occurred_at: "2026-11-20T10:00:00Z", violation_code: "x", description: null, level: 1, amount: 500_000, due_on: null, paid: false, paid_on: null };
    expect(summarizeDebt(debtLines([], [p], today)).total).toBe(500_000);
    const paid = { ...p, ...settlePenaltyPatch("2026-12-16") };
    expect(summarizeDebt(debtLines([], [paid], today)).total).toBe(0);
    expect(ledgerRows([], [paid], today)[0].open).toBe(0);
  });
  it("ledgerRows giữ cả dòng đã thu để hoàn tác, open khớp debtLines", async () => {
    const { debtLines } = await import("./domain");
    const { ledgerRows } = await import("./ledgerEdit");
    const invs = [inv("a", "t1", 1000, 1000, "2026-12-01"), inv("b", "t1", 2000, 500, "2026-12-20")];
    const rows = ledgerRows(invs, [], today);
    expect(rows.length).toBe(2);
    expect(rows.filter((r) => r.open > 0).map((r) => r.open)).toEqual(debtLines(invs, [], today).map((l) => l.open));
  });
  it("validateInvoiceForm: bắt lỗi và đổi sang số", async () => {
    const { validateInvoiceForm, invoiceToForm } = await import("./ledgerEdit");
    const base = invoiceToForm(inv("a", "t1", 1_000_000, 0, "2026-12-15"));
    expect("error" in validateInvoiceForm({ ...base, amount: "0" })).toBe(true);
    expect("error" in validateInvoiceForm({ ...base, period: "11/2026" })).toBe(true);
    expect("error" in validateInvoiceForm({ ...base, paid_amount: "2.000.000", paid_on: "2026-12-16" })).toBe(true);
    expect("error" in validateInvoiceForm({ ...base, paid_amount: "500.000", paid_on: "" })).toBe(true);
    const ok = validateInvoiceForm({ ...base, amount: "1.100.000", paid_amount: "1.100.000", paid_on: "2026-12-16" });
    expect("patch" in ok && ok.patch.amount).toBe(1_100_000);
    expect("patch" in ok && ok.patch.paid_amount).toBe(1_100_000);
    const unpaid = validateInvoiceForm({ ...base, paid_amount: "", paid_on: "2026-12-16" });
    expect("patch" in unpaid && unpaid.patch.paid_on).toBeNull();
  });
});
