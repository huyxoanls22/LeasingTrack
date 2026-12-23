import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/store";
import {
  activeOrLatest, BUCKETS, bucketIndex, debtLines, lateInterest, summarizeDebt, termsOf, minBillGross,
} from "../lib/domain";
import { fmtDate, parseMoney, tr, vnd } from "../lib/format";
import { supabase } from "../lib/supabase";
import {
  defaultDue, emptyInvoiceForm, invoiceToForm, ledgerRows, newInvoiceRow, settleInvoicePatch, settlePenaltyPatch, unsettleInvoicePatch, unsettlePenaltyPatch, validateInvoiceForm,
  type InvoiceForm, type LedgerRow,
} from "../lib/ledgerEdit";
import { feeLabel, iso } from "../lib/domain";
import { Card } from "../components/ui";
import InvoiceFields from "../components/InvoiceFields";

interface PenForm { amount: string; due_on: string; paid: boolean; paid_on: string }

export default function Debt() {
  const { data, today, reload } = useData();
  const [showPaid, setShowPaid] = useState(false);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [form, setForm] = useState<InvoiceForm | null>(null);
  const [pform, setPform] = useState<PenForm | null>(null);
  const [add, setAdd] = useState<{ tenantId: string; form: InvoiceForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const v = useMemo(() => {
    const lines = debtLines(data.invoices, data.penalties, today);
    const total = summarizeDebt(lines);
    const names = new Map(data.tenants.map((t) => [t.id, t.name]));
    const who: string[][] = BUCKETS.map(() => []);
    const whoNotDue: string[] = [];
    for (const l of lines) {
      const b = bucketIndex(l.overdue);
      const n = names.get(l.tenant_id) ?? "?";
      if (b >= 0) { if (!who[b].includes(n)) who[b].push(n); }
      else if (!whoNotDue.includes(n)) whoNotDue.push(n);
    }
    const rows = ledgerRows(data.invoices, data.penalties, today).map((r) => ({ ...r, shop: names.get(r.tenant_id) ?? "?" }));
    const per = data.tenants.map((t) => {
      const ts = termsOf(data.terms, t.id);
      const cur = activeOrLatest(ts, today);
      const mine = lines.filter((l) => l.tenant_id === t.id);
      const ds = summarizeDebt(mine);
      const int = lateInterest(mine, cur);
      return { t, cur, ds, int, mine };
    });
    return { lines, total, who, whoNotDue, rows, per };
  }, [data, today]);

  const hasLedger = data.invoices.length > 0 || data.penalties.length > 0;
  const maxB = Math.max(1, v.total.notDue, ...v.total.buckets);
  const live = v.per.filter((p) => !p.t.liquidated && p.cur);
  // Chỉ hiện khối hoàn cọc khi gian hàng đã thanh lý còn nợ hoặc phạt chưa thu; đã cấn trừ xong thì không hiện.
  const liq = v.per.filter((p) => p.t.liquidated && p.ds.total > 0);

  const openCount = v.rows.filter((r) => r.open > 0).length;
  const shownRows = showPaid ? v.rows : v.rows.filter((r) => r.open > 0);
  const todayIso = iso(today);

  const run = async (job: () => PromiseLike<{ error: { message: string } | null }>, okText: string): Promise<boolean> => {
    setBusy(true); setMsg(null);
    const { error } = await job();
    setBusy(false);
    if (error) { setMsg({ ok: false, text: error.message }); return false; }
    await reload();
    setMsg({ ok: true, text: okText });
    return true;
  };
  const rowTable = (r: LedgerRow) => (r.kind === "invoice" ? "invoices" : "penalties");
  const settle = (r: LedgerRow, shop: string) =>
    run(async () => {
      const q = supabase.from(rowTable(r)).update(r.kind === "invoice" ? settleInvoicePatch({ amount: r.amount }, todayIso) : settlePenaltyPatch(todayIso)).eq("id", r.id).select("id");
      const { data: d, error } = await q;
      return error ? { error } : d && d.length ? { error: null } : { error: { message: "Không cập nhật được (không có quyền hoặc dòng không còn)." } };
    }, `Đã đánh dấu thanh toán: ${shop}, ${r.label}${r.no ? " (HĐ " + r.no + ")" : ""}, ${vnd(r.amount)} đ.`);
  const unsettle = (r: LedgerRow, shop: string) =>
    run(async () => {
      const { data: d, error } = await supabase.from(rowTable(r)).update(r.kind === "invoice" ? unsettleInvoicePatch() : unsettlePenaltyPatch()).eq("id", r.id).select("id");
      return error ? { error } : d && d.length ? { error: null } : { error: { message: "Không cập nhật được." } };
    }, `Đã bỏ đánh dấu thanh toán: ${shop}, ${r.label}. Khoản này quay lại công nợ.`);
  const settleTenant = async (tenantId: string, name: string) => {
    const mine = v.rows.filter((r) => r.tenant_id === tenantId && r.open > 0);
    if (!mine.length) return;
    const sum = mine.reduce((a, r) => a + r.open, 0);
    if (!window.confirm(`Đánh dấu ${name} ĐÃ THANH TOÁN ĐỦ ${mine.length} khoản, tổng ${vnd(sum)} đ, ngày thu ${fmtDate(todayIso)}?\n\nCông nợ tổng sẽ giảm đúng ${vnd(sum)} đ. Bỏ đánh dấu được ở từng dòng (bật "Hiện cả khoản đã thu").`)) return;
    await run(async () => {
      const res = await Promise.all(mine.map((r) => supabase.from(rowTable(r)).update(r.kind === "invoice" ? settleInvoicePatch({ amount: r.amount }, todayIso) : settlePenaltyPatch(todayIso)).eq("id", r.id).select("id")));
      const bad = res.find((x) => x.error || !x.data || x.data.length === 0);
      return bad ? { error: { message: bad.error?.message ?? "Một số khoản không cập nhật được (không có quyền hoặc dòng không còn). Tải lại trang để xem tình trạng." } } : { error: null };
    }, `Đã đánh dấu ${name} thanh toán đủ ${mine.length} khoản, ${vnd(sum)} đ.`);
  };
  const removeInvoice = async (r: LedgerRow, shop: string) => {
    const warn = r.paidAmount > 0 ? `\n\nHóa đơn này đã ghi nhận thu ${vnd(r.paidAmount)} đ. Xóa là mất luôn ghi nhận thu.` : "";
    if (!window.confirm(`Xóa hóa đơn này? Không khôi phục được.\n\n${shop} · ${r.label}${r.no ? " · HĐ " + r.no : ""} · ${vnd(r.amount)} đ${warn}`)) return;
    const ok = await run(async () => {
      const { data: d, error } = await supabase.from("invoices").delete().eq("id", r.id).select("id");
      return error ? { error } : d && d.length ? { error: null } : { error: { message: "Không xóa được (không có quyền hoặc hóa đơn không còn)." } };
    }, `Đã xóa hóa đơn: ${shop}, ${r.label}. Công nợ đã tính lại.`);
    if (ok && editKey === r.key) cancelEdit();
  };
  const startEdit = (r: LedgerRow) => {
    setMsg(null); setEditKey(r.key);
    if (r.kind === "invoice") {
      const inv = data.invoices.find((i) => i.id === r.id);
      if (inv) { setForm(invoiceToForm(inv)); setPform(null); }
    } else {
      const pen = data.penalties.find((x) => x.id === r.id);
      if (pen) { setPform({ amount: String(pen.amount), due_on: r.due_on, paid: pen.paid, paid_on: pen.paid_on ?? "" }); setForm(null); }
    }
  };
  const cancelEdit = () => { setEditKey(null); setForm(null); setPform(null); };
  const saveEdit = async (r: LedgerRow) => {
    if (r.kind === "invoice" && form) {
      const res = validateInvoiceForm(form);
      if ("error" in res) return setMsg({ ok: false, text: res.error });
      const ok = await run(async () => {
        const { data: d, error } = await supabase.from("invoices").update(res.patch).eq("id", r.id).select("id");
        return error ? { error } : d && d.length ? { error: null } : { error: { message: "Không lưu được (không có quyền hoặc hóa đơn không còn)." } };
      }, "Đã lưu hóa đơn. Công nợ đã tính lại.");
      if (ok) cancelEdit();
    } else if (r.kind === "penalty" && pform) {
      const amount = parseMoney(pform.amount);
      if (!Number.isFinite(amount) || amount <= 0) return setMsg({ ok: false, text: "Mức phạt phải là số lớn hơn 0." });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(pform.due_on)) return setMsg({ ok: false, text: "Hạn thanh toán không hợp lệ." });
      if (pform.paid && !pform.paid_on) return setMsg({ ok: false, text: "Đã thu thì cần ngày thu." });
      const ok = await run(async () => {
        const { data: d, error } = await supabase.from("penalties").update({ amount, due_on: pform.due_on, paid: pform.paid, paid_on: pform.paid ? pform.paid_on : null }).eq("id", r.id).select("id");
        return error ? { error } : d && d.length ? { error: null } : { error: { message: "Không lưu được." } };
      }, "Đã lưu khoản phạt. Công nợ đã tính lại.");
      if (ok) cancelEdit();
    }
  };

  // Đổi kỳ thì hạn nhảy theo (ngày 15 tháng sau), trừ khi đã tự sửa hạn
  const changeAdd = (next: InvoiceForm) =>
    setAdd((a) => a && {
      ...a,
      form: next.period !== a.form.period && a.form.due_on === defaultDue(a.form.period) ? { ...next, due_on: defaultDue(next.period) } : next,
    });
  const saveAdd = async () => {
    if (!add) return;
    const res = newInvoiceRow(add.tenantId, add.form);
    if ("error" in res) return setMsg({ ok: false, text: res.error });
    const ok = await run(async () => {
      // insert (không upsert): trùng số hóa đơn thì báo lỗi, không ghi đè
      const { error } = await supabase.from("invoices").insert(res.row).select("id");
      if (!error) return { error: null };
      return { error: { message: error.code === "23505" ? "Gian hàng này đã có hóa đơn cùng số và cùng loại phí. Chưa lưu gì; nếu muốn đổi số tiền, bấm Sửa ở dòng đó." : error.message } };
    }, "Đã thêm hóa đơn. Công nợ đã tính lại.");
    if (ok) setAdd(null);
  };

  return (
    <main>
      <div className="hd"><h1>Công nợ</h1><span className="sub">tính đến {fmtDate(today.toISOString())} · số đã gồm VAT (theo sổ), phạt từ biên bản</span></div>

      <Card left={hasLedger ? undefined : "#98A6B2"}>
        <div className="hd"><p className="h">Tuổi nợ</p><span className="big" style={{ fontSize: 26, marginLeft: "auto" }}>{hasLedger ? <span className={v.total.overdue ? "red" : "grn"}>{tr(v.total.overdue)}</span> : <span className="gry">chưa có số liệu</span>}</span></div>
        <div className="sub">tính từ ngày hết hạn thanh toán{v.total.notDue > 0 ? ` · chưa đến hạn ${tr(v.total.notDue)}` : ""}</div>
        {!hasLedger && <div style={{ marginTop: 10 }}><Link to="/nhap-lieu" style={{ fontWeight: 600 }}>Đi tới Nhập liệu →</Link></div>}
        {hasLedger && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderTop: "1px solid #EDF1F4" }}>
            <div style={{ width: 96, flex: "none" }} className="sub">chưa đến hạn</div>
            <div className="bar" style={{ flex: "1 1 auto", minWidth: 0 }}><i style={{ width: `${(v.total.notDue / maxB) * 100}%`, background: "#2E90FA" }} /></div>
            <div style={{ width: 120, flex: "none", textAlign: "right", fontWeight: 600 }}>{v.total.notDue ? tr(v.total.notDue) : "0"}</div>
            <div style={{ width: 220, flex: "none" }} className="sub">{v.whoNotDue.join(", ") || "—"}</div>
          </div>
        )}
        {hasLedger && BUCKETS.map((b, i) => (
          <div key={b.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderTop: "1px solid #EDF1F4" }}>
            <div style={{ width: 96, flex: "none" }} className="sub">{b.label}</div>
            <div className="bar" style={{ flex: "1 1 auto", minWidth: 0 }}><i style={{ width: `${(v.total.buckets[i] / maxB) * 100}%`, background: i < 2 ? "#F79009" : "#D92D20" }} /></div>
            <div style={{ width: 120, flex: "none", textAlign: "right", fontWeight: 600 }}>{v.total.buckets[i] ? tr(v.total.buckets[i]) : "0"}</div>
            <div style={{ width: 220, flex: "none" }} className="sub">{v.who[i].join(", ") || "—"}</div>
          </div>
        ))}
      </Card>

      <Card>
          <div className="hd">
            <p className="h">{showPaid ? "Sổ hóa đơn và phạt" : "Hóa đơn còn phải thu"}</p>
            <span className="sub">{openCount} khoản chưa thu · tổng còn phải thu {vnd(v.total.total)} đ · xếp theo hạn thanh toán</span>
            <label className="sub" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={showPaid} onChange={(e) => setShowPaid(e.target.checked)} /> Hiện cả khoản đã thu
            </label>
            <button type="button" className="bt" disabled={busy || add != null} onClick={() => { setMsg(null); setAdd({ tenantId: "", form: emptyInvoiceForm(todayIso) }); }}>Thêm hóa đơn</button>
          </div>
          {msg && <div className={msg.ok ? "okbox" : "errbox"} style={{ margin: "10px 0" }} role="status">{msg.text}</div>}
          {add && (
            <form onSubmit={(e) => { e.preventDefault(); void saveAdd(); }} style={{ background: "#F7FAFC", padding: 12, margin: "10px 0", borderRadius: 8 }}>
              <div style={{ marginBottom: 12 }}><label className="lb" htmlFor="ai-tn">Gian hàng</label>
                <select id="ai-tn" className="in" value={add.tenantId} onChange={(e) => setAdd({ ...add, tenantId: e.target.value })}>
                  <option value="">— chọn gian hàng —</option>
                  {data.tenants.map((t) => <option key={t.id} value={t.id}>{t.name}{t.liquidated ? " (đã thanh lý)" : ""}</option>)}
                </select></div>
              <InvoiceFields id="ai" form={add.form} onChange={changeAdd} />
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="submit" className="bt" disabled={busy}>{busy ? "Đang lưu…" : "Lưu hóa đơn"}</button>
                <button type="button" className="bs" disabled={busy} onClick={() => { setAdd(null); setMsg(null); }}>Hủy</button>
              </div>
            </form>
          )}
          {shownRows.length === 0 ? <div className="sub" style={{ marginTop: 8 }}>Không còn khoản nào chưa thu.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table className="t">
                <thead><tr><th>Gian hàng</th><th>Số hóa đơn</th><th>Nội dung</th><th>Hạn thanh toán</th><th className="r">Số tiền</th><th className="r">Còn phải thu</th><th className="r">Tình trạng</th><th className="r">Thao tác</th></tr></thead>
                <tbody>
                  {shownRows.map((l) => {
                    const paid = l.open === 0;
                    const status = paid ? `đã thu ${fmtDate(l.paid_on)}` : l.overdue > 0 ? `quá hạn ${l.overdue} ngày` : l.overdue === 0 ? "đến hạn hôm nay" : `còn ${-l.overdue} ngày`;
                    return [
                      <tr key={l.key} style={paid ? { opacity: 0.7 } : undefined}>
                        <td><Link to={`/gian-hang/${l.tenant_id}`}>{l.shop}</Link></td>
                        <td>{l.no || "—"}</td>
                        <td>{l.label}</td>
                        <td>{fmtDate(l.due_on)}</td>
                        <td className="r">{vnd(l.amount)}</td>
                        <td className="r">{paid ? "0" : vnd(l.open)}{!paid && l.paidAmount > 0 ? <div className="sub">đã thu {vnd(l.paidAmount)}</div> : null}</td>
                        <td className={"r " + (paid ? "grn" : l.overdue > 0 ? "red" : "")}>{status}</td>
                        <td className="r" style={{ whiteSpace: "nowrap" }}>
                          {paid
                            ? <button type="button" className="lnk" disabled={busy} onClick={() => void unsettle(l, l.shop)}>Bỏ đã thu</button>
                            : <button type="button" className="lnk" disabled={busy} onClick={() => void settle(l, l.shop)}>Đã thu đủ</button>}{" "}
                          <button type="button" className="lnk" disabled={busy} onClick={() => (editKey === l.key ? cancelEdit() : startEdit(l))}>{editKey === l.key ? "Đóng" : "Sửa"}</button>
                          {l.kind === "invoice" && <>{" "}<button type="button" className="lnk" style={{ color: "var(--red)" }} disabled={busy} onClick={() => void removeInvoice(l, l.shop)}>Xóa</button></>}
                        </td>
                      </tr>,
                      editKey === l.key && (
                        <tr key={l.key + "e"}>
                          <td colSpan={8} style={{ background: "#F7FAFC" }}>
                            {l.kind === "invoice" && form && (
                              <div style={{ padding: "6px 0" }}>
                                <InvoiceFields id="di" form={form} onChange={setForm} />
                                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                                  <button type="button" className="bt" disabled={busy} onClick={() => void saveEdit(l)}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button>
                                  <button type="button" className="bs" disabled={busy} onClick={cancelEdit}>Hủy</button>
                                </div>
                              </div>
                            )}
                            {l.kind === "penalty" && pform && (
                              <div style={{ padding: "6px 0" }}>
                                <div className="two" style={{ marginBottom: 12 }}>
                                  <div><label className="lb" htmlFor="dp-am">Mức phạt (đồng)</label><input id="dp-am" className="in" inputMode="numeric" value={pform.amount} onChange={(e) => setPform({ ...pform, amount: e.target.value })} /></div>
                                  <div><label className="lb" htmlFor="dp-du">Hạn thanh toán</label><input id="dp-du" className="in" type="date" value={pform.due_on} onChange={(e) => setPform({ ...pform, due_on: e.target.value })} /></div>
                                  <div><label className="lb" htmlFor="dp-pd">Tình trạng</label>
                                    <select id="dp-pd" className="in" value={pform.paid ? "1" : "0"} onChange={(e) => setPform({ ...pform, paid: e.target.value === "1", paid_on: e.target.value === "1" && !pform.paid_on ? todayIso : pform.paid_on })}>
                                      <option value="0">Chưa thu</option><option value="1">Đã thu</option>
                                    </select></div>
                                  <div><label className="lb" htmlFor="dp-po">Ngày thu</label><input id="dp-po" className="in" type="date" value={pform.paid_on} onChange={(e) => setPform({ ...pform, paid_on: e.target.value })} /></div>
                                </div>
                                <div className="sub" style={{ marginBottom: 10 }}>Loại vi phạm và mô tả sửa ở tab Lập biên bản.</div>
                                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                                  <button type="button" className="bt" disabled={busy} onClick={() => void saveEdit(l)}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button>
                                  <button type="button" className="bs" disabled={busy} onClick={cancelEdit}>Hủy</button>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      ),
                    ];
                  })}
                </tbody>
              </table>
            </div>
          )}
      </Card>

      {hasLedger && (
        <Card>
          <div className="hd"><p className="h">Theo gian hàng</p><span className="sub">cọc phủ nợ = cọc ÷ nợ quá hạn · lãi = còn nợ × 0,05%/ngày × (ngày quá hạn − 15 ngày ân hạn)</span></div>
          <table className="t">
            <thead><tr><th>Gian hàng</th><th className="r">Nợ quá hạn</th><th className="r">Chưa đến hạn</th><th className="r">Lâu nhất</th><th className="r">Cọc</th><th className="r">Cọc phủ nợ</th><th className="r">Lãi chậm trả</th><th className="r">Đánh dấu</th></tr></thead>
            <tbody>
              {v.per.filter((p) => p.ds.total > 0).map((p) => {
                const dep = p.cur?.deposit_amount ?? 0;
                const cover = p.ds.overdue > 0 ? dep / p.ds.overdue : null;
                return (
                  <tr key={p.t.id}>
                    <td><Link to={`/gian-hang/${p.t.id}`}>{p.t.name}</Link></td>
                    <td className="r">{vnd(p.ds.overdue)}</td>
                    <td className="r">{vnd(p.ds.notDue)}</td>
                    <td className="r">{p.ds.maxOverdue ? p.ds.maxOverdue + " ngày" : "—"}</td>
                    <td className="r">{vnd(dep)}</td>
                    <td className={"r " + (cover == null ? "" : cover < 1 ? "red" : "grn")}>{cover == null ? "—" : cover.toFixed(2).replace(".", ",") + "×"}</td>
                    <td className="r">{p.int > 0 ? vnd(p.int) : "—"}</td>
                    <td className="r" style={{ whiteSpace: "nowrap" }}><button type="button" className="lnk" disabled={busy} onClick={() => void settleTenant(p.t.id, p.t.name)}>Đã thanh toán đủ</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {v.per.every((p) => p.ds.total === 0) && <div className="sub" style={{ paddingTop: 10 }}>Không có khoản nào còn phải thu.</div>}
        </Card>
      )}

      <Card>
        <div className="hd"><p className="h">Phải thu tối thiểu mỗi tháng theo hợp đồng</p><span className="sub">đồng, đã gồm VAT (thuê 10%, dịch vụ và tư vấn 8%) · khi MGF đã áp dụng · để đối chiếu với sổ</span></div>
        <div style={{ overflowX: "auto" }}><table className="t">
          <thead><tr><th>Gian hàng</th><th className="r">Tiền thuê tối thiểu</th><th className="r">Phí dịch vụ</th><th className="r">Khác</th><th className="r">Tổng</th><th>Ghi chú</th></tr></thead>
          <tbody>
            {[...live].sort((a, b) => minBillGross(b.cur!).total - minBillGross(a.cur!).total).map(({ t, cur }) => {
              const c = cur!;
              const g = minBillGross(c);
              const notes: string[] = [];
              if (c.mgf_waive_to && c.mgf_waive_to >= today.toISOString().slice(0, 10)) notes.push("MGF miễn đến " + fmtDate(c.mgf_waive_to));
              if (c.period_days) notes.push(`mỗi kỳ ${c.period_days} ngày`);
              if (c.svc_amount == null) notes.push("thiếu phí dịch vụ");
              if (c.storage_fee) notes.push("gồm thuê kho");
              notes.push(c.tiers ? "hoặc % doanh thu theo bậc" : `hoặc ${c.pct}% doanh thu nếu lớn hơn`);
              if (c.svc_pct) notes.push(`+ ${c.svc_pct}% doanh thu vào phí dịch vụ`);
              const expired = c.effective_to < today.toISOString().slice(0, 10);
              return (
                <tr key={t.id}>
                  <td><Link to={`/gian-hang/${t.id}`}>{t.name}</Link></td>
                  <td className="r">{vnd(g.rent)}</td>
                  <td className="r">{g.svc == null ? "—" : vnd(g.svc)}</td>
                  <td className="r">{g.other ? vnd(g.other) : "—"}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{vnd(g.total)}</td>
                  <td className="sub">{expired && <span className="red">điều khoản đã hết {fmtDate(c.effective_to)} · </span>}{notes.join(" · ")}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </Card>

      {liq.map(({ t, cur, ds }) => {
        const dep = cur?.deposit_amount ?? 0;
        return (
          <Card key={t.id} left="#98A6B2">
            <p className="h">{t.name} · đã thanh lý, hoàn cọc</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 32px", alignItems: "baseline", margin: "10px 0 4px" }}>
              <span><span className="sub">Cọc đang giữ</span> <b>{vnd(dep)} đ</b></span>
              <span><span className="sub">Nợ + phạt chưa thu</span> <b className={ds.total ? "red" : ""}>{hasLedger ? vnd(ds.total) + " đ" : "chưa nạp"}</b></span>
              <span><span className="sub">Trả tối đa</span> <b className="big" style={{ fontSize: 24 }}>{hasLedger ? vnd(Math.max(0, dep - ds.total)) + " đ" : "chưa tính được"}</b></span>
            </div>
            <div className="sub">Công thức: cọc − nợ còn lại − phạt chưa thu. Còn trừ tiếp nếu có hư hỏng mặt bằng khi bàn giao; điều kiện khấu trừ cần soát trong hợp đồng.</div>
          </Card>
        );
      })}
    </main>
  );
}
