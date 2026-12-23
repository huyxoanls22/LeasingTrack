import { FEE_TYPES, type InvoiceForm } from "../lib/ledgerEdit";
import { feeLabel } from "../lib/domain";
import { parseMoney, vnd } from "../lib/format";

/** Các ô nhập của một hóa đơn, dùng chung cho Thêm và Sửa. `id` là tiền tố để hai form không trùng id. */
export default function InvoiceFields({ id, form, onChange }: { id: string; form: InvoiceForm; onChange: (f: InvoiceForm) => void }) {
  const set = (patch: Partial<InvoiceForm>) => onChange({ ...form, ...patch });
  // Hiện lại số đã hiểu được để thấy ngay nếu gõ sai
  const echo = (s: string) => {
    if (!s.trim() || s === "0") return null;
    const n = parseMoney(s);
    return <div className="sub">{Number.isFinite(n) ? `= ${vnd(n)} đ` : "không đọc được số này"}</div>;
  };
  return (
    <>
      <div className="two" style={{ marginBottom: 12 }}>
        <div><label className="lb" htmlFor={id + "-no"}>Số hóa đơn</label><input id={id + "-no"} className="in" value={form.invoice_no} onChange={(e) => set({ invoice_no: e.target.value })} /></div>
        <div><label className="lb" htmlFor={id + "-ft"}>Loại phí</label>
          <select id={id + "-ft"} className="in" value={form.fee_type} onChange={(e) => set({ fee_type: e.target.value as InvoiceForm["fee_type"] })}>
            {FEE_TYPES.map((f) => <option key={f} value={f}>{feeLabel(f)}</option>)}
          </select></div>
        <div><label className="lb" htmlFor={id + "-pe"}>Kỳ (YYYY-MM)</label><input id={id + "-pe"} className="in" value={form.period} onChange={(e) => set({ period: e.target.value })} placeholder="2026-11" /></div>
        <div><label className="lb" htmlFor={id + "-am"}>Số tiền gồm VAT (đồng)</label><input id={id + "-am"} className="in" inputMode="numeric" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />{echo(form.amount)}</div>
        <div><label className="lb" htmlFor={id + "-is"}>Ngày xuất hóa đơn</label><input id={id + "-is"} className="in" type="date" value={form.issued_on} onChange={(e) => set({ issued_on: e.target.value })} /></div>
        <div><label className="lb" htmlFor={id + "-du"}>Hạn thanh toán</label><input id={id + "-du"} className="in" type="date" value={form.due_on} onChange={(e) => set({ due_on: e.target.value })} /></div>
        <div><label className="lb" htmlFor={id + "-pa"}>Đã thu (đồng, để trống nếu chưa thu)</label><input id={id + "-pa"} className="in" inputMode="numeric" value={form.paid_amount === "0" ? "" : form.paid_amount} onChange={(e) => set({ paid_amount: e.target.value })} />{echo(form.paid_amount)}</div>
        <div><label className="lb" htmlFor={id + "-po"}>Ngày thu</label><input id={id + "-po"} className="in" type="date" value={form.paid_on} onChange={(e) => set({ paid_on: e.target.value })} /></div>
      </div>
      <div style={{ marginBottom: 12 }}><label className="lb" htmlFor={id + "-nt"}>Ghi chú</label><input id={id + "-nt"} className="in" value={form.note} onChange={(e) => set({ note: e.target.value })} /></div>
    </>
  );
}
