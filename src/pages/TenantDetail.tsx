import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useData } from "../lib/store";
import {
  activeOrLatest, contractStatus, coverMonths, debtLines, deviations, expectedFee, expectedGross, feeLabel, lateInterest, mgfMonthly, mgfStatus,
  minBillGross, prevYearPeriod, summarizeDebt, svcMonthly, termsOf, termAt, toDate,
} from "../lib/domain";
import { fmtDate, num, parseMoney, vnd } from "../lib/format";
import { supabase } from "../lib/supabase";
import { violationByCode } from "../lib/penalties";
import { Card, Kpi } from "../components/ui";
import TermForm from "./TermForm";

export default function TenantDetail() {
  const { id } = useParams();
  const { data, today, reload } = useData();
  const [form, setForm] = useState<null | { base?: string }>(null);
  const [period, setPeriod] = useState(today.toISOString().slice(0, 7));
  const [revIn, setRevIn] = useState("");

  const t = data.tenants.find((x) => x.id === id);
  const ts = useMemo(() => (t ? termsOf(data.terms, t.id) : []), [data.terms, t]);
  const cur = activeOrLatest(ts, today);
  const cs = t ? contractStatus(t, ts, today) : null;

  const lines = useMemo(() => (t ? debtLines(data.invoices, data.penalties, today).filter((l) => l.tenant_id === t.id) : []), [data, t, today]);
  const ds = summarizeDebt(lines);
  const int = lateInterest(lines, cur);

  if (!t || !cs) return <main><div className="errbox">Không tìm thấy gian hàng. <Link to="/gian-hang">Quay lại</Link></div></main>;

  const invoices = data.invoices.filter((i) => i.tenant_id === t.id).sort((a, b) => b.due_on.localeCompare(a.due_on));
  const pens = data.penalties.filter((p) => p.tenant_id === t.id).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const revs = data.revenue.filter((r) => r.tenant_id === t.id).sort((a, b) => b.period.localeCompare(a.period));
  const cov = cur ? coverMonths(cur) : null;

  // máy tính thử: kỳ chọn dùng điều khoản có hiệu lực tại đầu kỳ, rơi về điều khoản gần nhất
  const periodTerm = /^\d{4}-\d{2}$/.test(period) ? termAt(ts, toDate(period + "-15")) ?? cur : cur;
  const typed = revIn.trim() === "" ? NaN : parseMoney(revIn);
  const revNum = Number.isFinite(typed) ? typed : null;
  const stored = revs.find((r) => r.period === period)?.amount;
  const revenue = revNum ?? stored ?? null;
  const prevRev = revs.find((r) => r.period === prevYearPeriod(period))?.amount ?? null;
  const exp = periodTerm && revenue != null && isFinite(revenue) ? expectedFee(periodTerm, period, revenue, prevRev) : null;
  const gx = exp ? expectedGross(exp) : null;

  const done = async () => { setForm(null); await reload(); };

  const [liqErr, setLiqErr] = useState<string | null>(null);
  const toggleLiquidated = async () => {
    const next = !t.liquidated;
    const ok = window.confirm(next
      ? `Đánh dấu "${t.name}" ĐÃ THANH LÝ (đã chấm dứt và hoàn trả mặt bằng)?\n\nGian hàng sẽ rời khỏi Việc cần làm, công nợ tối thiểu và biên bản. Dữ liệu giữ nguyên, bỏ đánh dấu được.`
      : `Bỏ đánh dấu đã thanh lý của "${t.name}"?`);
    if (!ok) return;
    setLiqErr(null);
    const { data: upd, error } = await supabase.from("tenants").update({ liquidated: next }).eq("id", t.id).select("id");
    if (error) return setLiqErr(error.message);
    if (!upd || upd.length === 0) return setLiqErr("Không cập nhật được (không có quyền hoặc gian hàng không còn).");
    await reload();
  };

  return (
    <main>
      <div className="hd">
        <Link to="/gian-hang" className="sub">← Gian hàng</Link>
        <h1>{t.name}</h1>
        <span className="sub">{t.legal_name}</span>
        {t.liquidated && <span className="chip">đã thanh lý</span>}
        <button type="button" className="lnk" onClick={() => void toggleLiquidated()}>{t.liquidated ? "Bỏ đánh dấu đã thanh lý" : "Đánh dấu đã thanh lý"}</button>
        {liqErr && <span className="sub" style={{ color: "#D92D20" }}>{liqErr}</span>}
      </div>

      <div className="row">
        <Kpi label="Hợp đồng" value={t.liquidated ? "Đã thanh lý" : cs.state === "expired" ? `Hết ${-(cs.daysLeft ?? 0)} ngày` : cs.state === "none" ? "Chưa có" : `Còn ${cs.daysLeft} ngày`}
          cls={cs.state === "expired" ? "red" : cs.daysLeft != null && cs.daysLeft <= 180 ? "amb" : "grn"} note={cs.end ? `đến ${fmtDate(cs.end)}` : undefined} />
        <Kpi label="Tiền cọc" value={cur ? vnd(cur.deposit_amount) : "—"} note={cov == null ? undefined : `${num(cov, 1)} tháng so với phải thu tối thiểu${cur?.svc_amount == null ? " (chưa có phí dịch vụ)" : ""}`} />
        <Kpi label="Phải thu tối thiểu / tháng" value={cur ? vnd(minBillGross(cur).total) : "—"} note={cur?.period_days ? `mỗi kỳ ${cur.period_days} ngày · gồm VAT` : "gồm VAT"} />
        <Kpi label="Nợ quá hạn" value={vnd(ds.overdue)} cls={ds.overdue ? "red" : "grn"}
          note={ds.overdue ? `lâu nhất ${ds.maxOverdue} ngày${int > 0 ? ` · lãi chậm trả ${vnd(int)}` : ""}` : "không có"} />
      </div>

      <Card>
        <div className="hd"><p className="h">Hợp đồng và phụ lục</p><span className="sub">mỗi văn bản là một dòng hiệu lực theo thời gian, phụ lục mới không ghi đè dòng cũ</span>
          <button className="bs" style={{ marginLeft: "auto" }} onClick={() => setForm({})}>Thêm phụ lục</button></div>
        {form && (
          <div style={{ marginTop: 12 }}>
            <TermForm tenantId={t.id} terms={ts} base={form.base ? ts.find((x) => x.id === form.base) : undefined} onDone={() => void done()} onCancel={() => setForm(null)} />
          </div>
        )}
        {ts.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Chưa có điều khoản.</div>}
        {ts.map((x) => {
          const isCur = cur?.id === x.id;
          return (
            <div className="tr" key={x.id} style={{ alignItems: "flex-start" }}>
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <b>{x.label}</b> {isCur && <span className="chip">đang áp dụng</span>}
                <div className="sub">{fmtDate(x.effective_from)} → {fmtDate(x.effective_to)}{x.source_file ? ` · ${x.source_file}` : ""}</div>
              </div>
              <div style={{ flex: "2 1 380px", minWidth: 0 }}>
                <div>
                  {x.price_structure === "pct" ? `${x.pct}% doanh thu` : x.price_structure === "fixed" ? `Cố định ${vnd(mgfMonthly(x))} đ/tháng` : `max(${vnd(x.mgf_amount)} đ${x.mgf_unit === "per_m2" ? "/m²" : ""}; ${x.tiers ? "% theo bậc" : x.pct + "%"})`}
                  {" · "}{num(x.area, 2)} m²
                </div>
                <div className="sub">
                  Dịch vụ {x.svc_amount == null ? "chưa có" : vnd(svcMonthly(x)) + " đ/tháng"}{x.svc_pct ? ` + ${x.svc_pct}% doanh thu` : ""}
                  {x.staff_fee ? ` · phí nhân sự ${vnd(x.staff_fee)} (chưa VAT)` : ""}{x.storage_fee ? ` · kho ${vnd(x.storage_fee)}` : ""}
                  {" · "}cọc {vnd(x.deposit_amount)} · ân hạn {x.grace_days} ngày · lãi {num(x.late_interest_pct, 3)}%/ngày
                </div>
                {x.mgf_waive_to && <div className="sub">MGF miễn đến {fmtDate(x.mgf_waive_to)}</div>}
                {x.note && <div className="sub">{x.note}</div>}
                {x.confirm_items.length > 0 && <div className="amb" style={{ fontSize: 13, marginTop: 4 }}>Cần xác nhận: {x.confirm_items.join("; ")}</div>}
              </div>
              <button className="bs" style={{ minHeight: 36, padding: "4px 12px" }} onClick={() => setForm({ base: x.id })}>Sửa</button>
            </div>
          );
        })}
      </Card>

      {cur && deviations(cur).length > 0 && (
        <Card>
          <p className="h">Điều khoản lệch chuẩn</p>
          {deviations(cur).map((d, i) => <div className="tr" key={i}><span style={{ flex: "1 1 240px" }}>{d.what}</span><span className="amb" style={{ flex: "1 1 280px" }}>{d.val}</span><span className="sub">chuẩn: {d.std}</span></div>)}
        </Card>
      )}

      {cur && !t.liquidated && (
        <Card>
          <div className="hd"><p className="h">Tính thử phải thu theo doanh thu</p><span className="sub">kết quả gồm VAT (thuê 10%, dịch vụ 8%) · doanh thu nhập vào là chưa VAT · công thức hiện bên dưới</span></div>
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ flex: "1 1 160px" }}><label className="lb" htmlFor="pp">Kỳ (YYYY-MM)</label><input id="pp" className="in" value={period} onChange={(e) => { setPeriod(e.target.value); setRevIn(""); }} /></div>
            <div style={{ flex: "2 1 240px" }}><label className="lb" htmlFor="pr">Doanh thu chưa VAT (đồng)</label>
              <input id="pr" className="in" inputMode="numeric" value={revIn} placeholder={stored != null ? `đã có: ${vnd(stored)}` : "nhập doanh thu"} onChange={(e) => setRevIn(e.target.value)} /></div>
          </div>
          {exp && gx && periodTerm && (
            <div style={{ marginTop: 14 }}>
              <div className="tr first"><span style={{ flex: "1 1 200px" }}>Tiền thuê</span><b>{vnd(gx.rent)} đ</b>
                <span className="sub">(chưa VAT: 
                  {periodTerm.price_structure === "pct" ? `${num(exp.rate, 2)}% × ${vnd(revenue)}` :
                    exp.status === "waived" ? `MGF miễn, lấy ${num(exp.rate, 2)}% × ${vnd(revenue)} = ${vnd(exp.share)}` :
                      periodTerm.price_structure === "fixed" ? `cố định ${vnd(mgfMonthly(periodTerm))}` :
                        `max(MGF ${vnd(mgfMonthly(periodTerm))}; ${num(exp.rate, 2)}% × ${vnd(revenue)} = ${vnd(exp.share)})`}
                  {") "}{mgfStatus(periodTerm, period) === "partial" ? " · tháng miễn một phần, kiểm tra thủ công" : ""}
                </span></div>
              {periodTerm.growth_tiers && !periodTerm.tiers?.[period] && (
                exp.needsPrev
                  ? <div className="notice" style={{ marginTop: 8 }}>Điều khoản này tính tỷ lệ theo tăng trưởng so với cùng tháng năm trước, nhưng chưa có doanh thu {prevYearPeriod(period)}. Đang tạm lấy {periodTerm.pct}%. Nạp doanh thu kỳ đó ở Nhập liệu.</div>
                  : <div className="sub" style={{ marginTop: 6 }}>Tăng trưởng = ({vnd(revenue)} − {vnd(prevRev)}) ÷ {vnd(prevRev)} = {num(exp.growth ?? 0, 2)}% → tỷ lệ {num(exp.rate, 0)}%</div>
              )}
              <div className="tr"><span style={{ flex: "1 1 200px" }}>Phí dịch vụ</span><b>{exp.svcUnknown ? "chưa có đơn giá" : vnd(gx.service) + " đ"}</b></div>
              {exp.staff > 0 && <div className="tr"><span style={{ flex: "1 1 200px" }}>Phí nhân sự</span><b>{vnd(gx.staff)} đ</b></div>}
              {exp.storage > 0 && <div className="tr"><span style={{ flex: "1 1 200px" }}>Thuê kho</span><b>{vnd(gx.storage)} đ</b></div>}
              <div className="tr"><span style={{ flex: "1 1 200px", fontWeight: 700 }}>Tổng gồm VAT</span><b className="big" style={{ fontSize: 22 }}>{vnd(gx.total)} đ</b>{exp.svcUnknown && <span className="amb">chưa gồm phí dịch vụ</span>}</div>
              <div className="sub">Điều khoản dùng: {periodTerm.label} ({fmtDate(periodTerm.effective_from)} → {fmtDate(periodTerm.effective_to)}). Điện, nước tính riêng theo công tơ.</div>
            </div>
          )}
        </Card>
      )}

      <Card>
        <p className="h">Công nợ chi tiết</p>
        {lines.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Không có khoản nào còn phải thu.</div>}
        {lines.length > 0 && (
          <table className="t">
            <thead><tr><th>Khoản</th><th>Hạn</th><th className="r">Còn phải thu</th><th className="r">Quá hạn</th></tr></thead>
            <tbody>{[...lines].sort((a, b) => b.overdue - a.overdue).map((l) => (
              <tr key={l.refId + l.kind}><td>{l.label}</td><td>{fmtDate(l.due_on)}</td><td className="r">{vnd(l.open)}</td><td className={"r " + (l.overdue > 0 ? "red" : "")}>{l.overdue > 0 ? l.overdue + " ngày" : "chưa đến hạn"}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>

      <Card>
        <p className="h">Hóa đơn đã nạp</p>
        {invoices.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Chưa có hóa đơn. Vào Nhập liệu để nạp sổ công nợ.</div>}
        {invoices.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table className="t">
              <thead><tr><th>Hóa đơn</th><th>Kỳ</th><th>Loại</th><th className="r">Số tiền</th><th className="r">Đã thu</th><th>Hạn</th></tr></thead>
              <tbody>{invoices.slice(0, 60).map((i) => (
                <tr key={i.id}><td>{i.invoice_no}{i.direction === "tra" ? " (trả)" : ""}</td><td>{i.period}</td><td>{feeLabel(i.fee_type)}</td><td className="r">{vnd(i.amount)}</td><td className="r">{vnd(i.paid_amount)}</td><td>{fmtDate(i.due_on)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="row">
        <Card style={{ flex: "1 1 420px" }}>
          <p className="h">Biên bản vi phạm</p>
          {pens.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Chưa có.</div>}
          {pens.map((p) => <div className="tr" key={p.id}><span style={{ flex: "1 1 200px" }}>{fmtDate(p.occurred_at)} · {violationByCode(p.violation_code)?.label ?? p.violation_code} (lần {p.level})</span><b>{vnd(p.amount)}</b><span className={p.paid || p.amount === 0 ? "grn" : "red"}>{p.amount === 0 ? "nhắc nhở" : p.paid ? "đã thu" : "chưa thu"}</span></div>)}
        </Card>
        <Card style={{ flex: "1 1 320px" }}>
          <p className="h">Doanh thu đã nạp</p>
          {revs.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Chưa có.</div>}
          {revs.slice(0, 12).map((r) => <div className="tr" key={r.id}><span style={{ flex: "1 1 100px" }}>{r.period}</span><b>{vnd(r.amount)}</b></div>)}
        </Card>
      </div>
    </main>
  );
}
