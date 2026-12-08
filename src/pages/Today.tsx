import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/store";
import { activeOrLatest, buildAlerts, contractStatus, debtLines, summarizeDebt, termsOf } from "../lib/domain";
import { fmtDate, tr } from "../lib/format";
import { Card, Kpi, SEV_CLS, SEV_COLOR } from "../components/ui";

export default function Today() {
  const { data, today } = useData();
  const v = useMemo(() => {
    const alerts = buildAlerts(data, today);
    let expired = 0, soon = 0, dep = 0, live = 0;
    let longestExpired = { name: "", days: 0 };
    for (const t of data.tenants) {
      const ts = termsOf(data.terms, t.id);
      const cs = contractStatus(t, ts, today);
      const cur = activeOrLatest(ts, today);
      if (t.liquidated) continue;
      live++;
      if (cur) dep += cur.deposit_amount;
      if (cs.state === "expired" && cs.daysLeft != null) {
        expired++;
        if (-cs.daysLeft > longestExpired.days) longestExpired = { name: t.name, days: -cs.daysLeft };
      } else if (cs.state === "active" && cs.daysLeft != null && cs.daysLeft <= 180) soon++;
    }
    const lines = debtLines(data.invoices, data.penalties, today);
    const ds = summarizeDebt(lines);
    const owing = new Set(lines.filter((l) => l.overdue > 0).map((l) => l.tenant_id)).size;
    return { alerts, expired, soon, dep, live, longestExpired, ds, owing, hasLedger: data.invoices.length > 0 };
  }, [data, today]);

  const lastInvoice = data.invoices.reduce((m, i) => (i.due_on > m ? i.due_on : m), "");
  const lastRev = data.revenue.reduce((m, r) => (r.period > m ? r.period : m), "");

  return (
    <main>
      <div className="hd"><h1>Hôm nay</h1><span className="sub">{fmtDate(today.toISOString())} · số tiền đã gồm VAT trừ khi ghi khác (tiền cọc theo hợp đồng)</span></div>
      <div className="row">
        <Kpi label="Hợp đồng quá hạn, chưa thấy gia hạn" value={v.expired} cls={v.expired ? "red" : ""}
          note={v.expired ? `lâu nhất ${v.longestExpired.name} (${v.longestExpired.days} ngày)` : "không có"} />
        <Kpi label="Hợp đồng hết hạn trong 180 ngày" value={v.soon} cls={v.soon ? "amb" : ""} note="đang hiệu lực" />
        <Kpi label="Cọc đang giữ theo hợp đồng" value={tr(v.dep)} note={`${v.live} gian hàng đang theo dõi`} />
        {v.hasLedger
          ? <Kpi label="Nợ quá hạn" value={tr(v.ds.overdue)} cls={v.ds.overdue ? "red" : "grn"} note={v.ds.overdue ? `${v.owing} gian hàng · lâu nhất ${v.ds.maxOverdue} ngày` : "không có nợ quá hạn"} />
          : <Kpi label="Còn phải thu" value="chưa có" cls="gry" note="chờ nạp sổ công nợ Leasing" />}
      </div>
      <Card>
        <div className="hd"><p className="h">Việc cần làm</p><span className="sub">{v.alerts.length} việc · xếp theo mức độ</span></div>
        {v.alerts.length === 0 && <div className="sub" style={{ paddingTop: 12 }}>Chưa có việc nào cần xử lý.</div>}
        {v.alerts.map((a, i) => (
          <div key={i} className="tr" style={{ padding: "14px 0", alignItems: "stretch", flexWrap: "nowrap", gap: 14 }}>
            <div style={{ flex: "none", width: 4, borderRadius: 4, background: SEV_COLOR[a.sev] }} />
            <div style={{ flex: "1 1 auto", minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{a.tenantId ? <Link to={`/gian-hang/${a.tenantId}`} style={{ color: "inherit" }}>{a.what}</Link> : a.what}</div>
              <div className="sub">{a.who} · {a.why}</div>
            </div>
            <div style={{ flex: "none", textAlign: "right" }}>
              <div style={{ fontWeight: 600 }} className={SEV_CLS[a.sev]}>{a.when}</div>
              <div className="sub">{a.tag}</div>
            </div>
          </div>
        ))}
      </Card>
      <Card style={{ display: "flex", flexWrap: "wrap", gap: "8px 28px", alignItems: "center" }}>
        <span className="sub">Nguồn số liệu</span>
        <span><b>Sổ công nợ Leasing</b> <span className="sub">{data.invoices.length ? `${data.invoices.length} dòng, hạn mới nhất ${fmtDate(lastInvoice)}` : "chưa nạp"}</span></span>
        <span><b>Doanh thu</b> <span className="sub">{lastRev ? `đến kỳ ${lastRev}` : "chưa nạp"}</span></span>
        <Link to="/nhap-lieu" style={{ marginLeft: "auto" }}>Nhập liệu →</Link>
      </Card>
    </main>
  );
}
