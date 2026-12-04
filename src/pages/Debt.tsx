import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/store";
import {
  activeOrLatest, BUCKETS, bucketIndex, debtLines, lateInterest, mgfMonthly, minBill, summarizeDebt, svcMonthly, termsOf, vatOf,
} from "../lib/domain";
import { fmtDate, tr, vnd } from "../lib/format";
import { Card } from "../components/ui";

export default function Debt() {
  const { data, today } = useData();
  const v = useMemo(() => {
    const lines = debtLines(data.invoices, data.penalties, today);
    const total = summarizeDebt(lines);
    const names = new Map(data.tenants.map((t) => [t.id, t.name]));
    const who: string[][] = BUCKETS.map(() => []);
    for (const l of lines) {
      const b = bucketIndex(l.overdue);
      if (b >= 0) { const n = names.get(l.tenant_id) ?? "?"; if (!who[b].includes(n)) who[b].push(n); }
    }
    const per = data.tenants.map((t) => {
      const ts = termsOf(data.terms, t.id);
      const cur = activeOrLatest(ts, today);
      const mine = lines.filter((l) => l.tenant_id === t.id);
      const ds = summarizeDebt(mine);
      const int = lateInterest(mine, cur);
      return { t, cur, ds, int, mine };
    });
    return { lines, total, who, per };
  }, [data, today]);

  const hasLedger = data.invoices.length > 0 || data.penalties.length > 0;
  const maxB = Math.max(1, ...v.total.buckets);
  const live = v.per.filter((p) => !p.t.liquidated && p.cur);
  const liq = v.per.filter((p) => p.t.liquidated);

  return (
    <main>
      <div className="hd"><h1>Công nợ</h1><span className="sub">tính đến {fmtDate(today.toISOString())} · số đã gồm VAT (theo sổ), phạt từ biên bản</span></div>

      <Card left={hasLedger ? undefined : "#98A6B2"}>
        <div className="hd"><p className="h">Tuổi nợ</p><span className="big" style={{ fontSize: 26, marginLeft: "auto" }}>{hasLedger ? <span className={v.total.overdue ? "red" : "grn"}>{tr(v.total.overdue)}</span> : <span className="gry">chưa có số liệu</span>}</span></div>
        <div className="sub">tính từ ngày hết hạn thanh toán{v.total.notDue > 0 ? ` · chưa đến hạn ${tr(v.total.notDue)}` : ""}</div>
        {!hasLedger && <div style={{ marginTop: 10 }}><Link to="/nhap-lieu" style={{ fontWeight: 600 }}>Đi tới Nhập liệu →</Link></div>}
        {hasLedger && BUCKETS.map((b, i) => (
          <div key={b.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderTop: "1px solid #EDF1F4" }}>
            <div style={{ width: 96, flex: "none" }} className="sub">{b.label}</div>
            <div className="bar" style={{ flex: "1 1 auto", minWidth: 0 }}><i style={{ width: `${(v.total.buckets[i] / maxB) * 100}%`, background: i < 2 ? "#F79009" : "#D92D20" }} /></div>
            <div style={{ width: 120, flex: "none", textAlign: "right", fontWeight: 600 }}>{v.total.buckets[i] ? tr(v.total.buckets[i]) : "0"}</div>
            <div style={{ width: 220, flex: "none" }} className="sub">{v.who[i].join(", ") || "—"}</div>
          </div>
        ))}
      </Card>

      {hasLedger && (
        <Card>
          <div className="hd"><p className="h">Theo gian hàng</p><span className="sub">cọc phủ nợ = cọc ÷ nợ quá hạn · lãi = còn nợ × 0,05%/ngày × (ngày quá hạn − 15 ngày ân hạn)</span></div>
          <table className="t">
            <thead><tr><th>Gian hàng</th><th className="r">Nợ quá hạn</th><th className="r">Chưa đến hạn</th><th className="r">Lâu nhất</th><th className="r">Cọc</th><th className="r">Cọc phủ nợ</th><th className="r">Lãi chậm trả</th></tr></thead>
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
                  </tr>
                );
              })}
            </tbody>
          </table>
          {v.per.every((p) => p.ds.total === 0) && <div className="sub" style={{ paddingTop: 10 }}>Không có khoản nào còn phải thu.</div>}
        </Card>
      )}

      <Card>
        <div className="hd"><p className="h">Phải thu tối thiểu mỗi tháng theo hợp đồng</p><span className="sub">đồng · cột "chưa VAT" và "gồm VAT" (VAT 10%) · khi MGF đã áp dụng · để đối chiếu với sổ</span></div>
        <div style={{ overflowX: "auto" }}><table className="t">
          <thead><tr><th>Gian hàng</th><th className="r">Tiền thuê tối thiểu (chưa VAT)</th><th className="r">VAT 10%</th><th className="r">Tiền thuê gồm VAT</th><th className="r">Phí dịch vụ</th><th className="r">Khác</th><th className="r">Tổng chưa VAT</th><th className="r">Tổng gồm VAT</th><th>Ghi chú</th></tr></thead>
          <tbody>
            {[...live].sort((a, b) => minBill(b.cur!) - minBill(a.cur!)).map(({ t, cur }) => {
              const c = cur!;
              const notes: string[] = [];
              if (c.mgf_waive_to && c.mgf_waive_to >= today.toISOString().slice(0, 10)) notes.push("MGF miễn đến " + fmtDate(c.mgf_waive_to));
              if (c.period_days) notes.push(`mỗi kỳ ${c.period_days} ngày`);
              if (c.svc_amount == null) notes.push("thiếu phí dịch vụ");
              if (c.staff_fee) notes.push("phí tư vấn chưa VAT");
              if (c.storage_fee) notes.push("gồm thuê kho");
              notes.push(c.tiers ? "hoặc % doanh thu theo bậc" : `hoặc ${c.pct}% doanh thu nếu lớn hơn`);
              if (c.svc_pct) notes.push(`+ ${c.svc_pct}% doanh thu vào phí dịch vụ`);
              const expired = c.effective_to < today.toISOString().slice(0, 10);
              return (
                <tr key={t.id}>
                  <td><Link to={`/gian-hang/${t.id}`}>{t.name}</Link></td>
                  <td className="r">{vnd(mgfMonthly(c))}</td>
                  <td className="r">{vnd(vatOf(mgfMonthly(c)))}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{vnd(mgfMonthly(c) + vatOf(mgfMonthly(c)))}</td>
                  <td className="r">{svcMonthly(c) == null ? "—" : vnd(svcMonthly(c))}</td>
                  <td className="r">{c.staff_fee + c.storage_fee ? vnd(c.staff_fee + c.storage_fee) : "—"}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{vnd(minBill(c))}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{vnd(minBill(c) + vatOf(minBill(c)))}</td>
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
