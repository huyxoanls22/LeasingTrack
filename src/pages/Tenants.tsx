import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/store";
import {
  activeOrLatest, addDays, contractStatus, coverMonths, daysBetween, debtLines, deviations, iso, minBillGross, summarizeDebt, tenantBucket, termsOf, toDate, type TenantBucket,
} from "../lib/domain";
import { fmtDate, num, tr } from "../lib/format";
import { supabase } from "../lib/supabase";
import { Card } from "../components/ui";

export default function Tenants() {
  const { data, today, reload } = useData();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [legal, setLegal] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | TenantBucket>("all");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const rows = useMemo(() => {
    const lines = debtLines(data.invoices, data.penalties, today);
    return data.tenants.map((t) => {
      const ts = termsOf(data.terms, t.id);
      const cs = contractStatus(t, ts, today);
      const cur = activeOrLatest(ts, today);
      const ds = summarizeDebt(lines.filter((l) => l.tenant_id === t.id));
      const cov = cur ? coverMonths(cur) : null;
      const color = t.liquidated ? "#98A6B2" : cs.state === "expired" ? "#D92D20" : cs.daysLeft != null && cs.daysLeft <= 180 ? "#F79009" : "#12B76A";
      const start = ts[0]?.effective_from;
      return { t, ts, cs, cur, ds, cov, color, start, bucket: tenantBucket(t, cs) };
    }).sort((a, b) => {
      const rank = (x: typeof a) => (x.t.liquidated ? 2 : x.cs.state === "expired" ? 0 : 1);
      return rank(a) - rank(b) || (a.cs.daysLeft ?? 99999) - (b.cs.daysLeft ?? 99999);
    });
  }, [data, today]);

  // thang thời gian: từ đầu tháng trước đến 12 tháng
  const t0 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const t1 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 11, 1));
  const span = daysBetween(t1, t0);
  const pos = (d: Date) => Math.max(0, Math.min(100, (daysBetween(d, t0) / span) * 100));
  const months: { label: string; w: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const a = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + i, 1));
    const b = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + i + 1, 1));
    months.push({ label: `Th${a.getUTCMonth() + 1}${a.getUTCMonth() === 0 || i === 0 ? "/" + String(a.getUTCFullYear()).slice(2) : ""}`, w: (daysBetween(b, a) / span) * 100 });
  }

  const FILTERS: { key: "all" | TenantBucket; label: string }[] = [
    { key: "all", label: "Tất cả" },
    { key: "active", label: "Còn hạn" },
    { key: "soon", label: "Sắp hết hạn" },
    { key: "expired", label: "Quá hạn" },
    { key: "liquidated", label: "Đã thanh lý" },
  ];
  const countOf = (k: "all" | TenantBucket) => (k === "all" ? rows.length : rows.filter((r) => r.bucket === k).length);
  const shown = rows.filter((r) => filter === "all" || r.bucket === filter);

  const removeTenant = async (id: string) => {
    const t = data.tenants.find((x) => x.id === id);
    if (!t) return;
    const n = {
      terms: data.terms.filter((x) => x.tenant_id === id).length,
      invoices: data.invoices.filter((x) => x.tenant_id === id).length,
      penalties: data.penalties.filter((x) => x.tenant_id === id).length,
      revenue: data.revenue.filter((x) => x.tenant_id === id).length,
    };
    const typed = window.prompt(
      `XÓA gian hàng "${t.name}"?\n\nSẽ xóa vĩnh viễn kèm theo: ${n.terms} dòng điều khoản, ${n.invoices} hóa đơn, ${n.penalties} biên bản phạt, ${n.revenue} kỳ doanh thu. Không khôi phục được.\n\nGõ đúng tên gian hàng để xác nhận:`,
    );
    if (typed == null) return;
    if (typed.trim() !== t.name) return setMsg({ ok: false, text: "Tên gõ không khớp, chưa xóa gì." });
    setMsg(null);
    const { data: gone, error } = await supabase.from("tenants").delete().eq("id", id).select("id");
    if (error) return setMsg({ ok: false, text: error.message });
    if (!gone || gone.length === 0) return setMsg({ ok: false, text: "Không xóa được (không có quyền hoặc gian hàng không còn)." });
    setMsg({ ok: true, text: `Đã xóa gian hàng ${t.name}.` });
    await reload();
  };

  const odd = rows.flatMap((r) => (r.t.liquidated || !r.cur ? [] : deviations(r.cur).map((d) => ({ shop: r.t.name, ...d }))));

  const addTenant = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const code = name.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const { error } = await supabase.from("tenants").insert({ code, name: name.trim(), legal_name: legal.trim() || null });
    if (error) return setErr(error.message);
    setName(""); setLegal(""); setAdding(false);
    await reload();
  };

  return (
    <main>
      <div className="hd">
        <h1>Gian hàng</h1>
        <span className="sub">{rows.filter((r) => !r.t.liquidated).length} gian hàng theo hồ sơ · {rows.filter((r) => r.cs.state === "expired").length} quá hạn hợp đồng · {rows.filter((r) => r.t.liquidated).length} đã thanh lý</span>
        <button className="bs" style={{ marginLeft: "auto" }} onClick={() => setAdding(!adding)}>{adding ? "Đóng" : "Thêm gian hàng"}</button>
      </div>
      {adding && (
        <form onSubmit={addTenant} className="card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 240px" }}><label className="lb" htmlFor="nn">Tên gian hàng</label><input id="nn" className="in" value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div style={{ flex: "1 1 240px" }}><label className="lb" htmlFor="nl">Pháp nhân</label><input id="nl" className="in" value={legal} onChange={(e) => setLegal(e.target.value)} /></div>
          <button className="bt">Thêm</button>
          {err && <div className="errbox" style={{ flexBasis: "100%" }}>{err}</div>}
          <div className="sub" style={{ flexBasis: "100%" }}>Sau khi thêm, vào hồ sơ gian hàng để nhập điều khoản hợp đồng.</div>
        </form>
      )}
      {msg && <div className={msg.ok ? "okbox" : "errbox"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <div className="pick" role="tablist" style={{ marginBottom: 12 }}>
        {FILTERS.map((f) => (
          <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className={"cp" + (filter === f.key ? " on" : "")} onClick={() => setFilter(f.key)}>
            {f.label} ({countOf(f.key)})
          </button>
        ))}
      </div>
      {shown.length === 0 && <div className="sub" style={{ marginBottom: 12 }}>Không có gian hàng nào trong nhóm này.</div>}
      <div className="row">
        {shown.map(({ t, cs, cur, ds, cov, color }) => {
          const stateTxt = t.liquidated ? "đã thanh lý" : cs.state === "expired" ? `hết hạn ${-(cs.daysLeft ?? 0)} ngày` : cs.state === "none" ? "chưa có điều khoản" : `còn ${cs.daysLeft} ngày`;
          const scol = { "#D92D20": "#C01B11", "#F79009": "#9A5500", "#12B76A": "#05713F", "#98A6B2": "#5F6F7C" }[color];
          const covCls = cov == null ? "gry" : cov < 1.5 ? "red" : cov < 2 ? "amb" : "grn";
          return (
            <Link key={t.id} to={`/gian-hang/${t.id}`} className="card" style={{ flex: "1 1 380px", borderLeft: `4px solid ${color}`, padding: "16px 18px", color: "inherit", textDecoration: "none" }}>
              <div className="hd" style={{ gap: "4px 10px" }}><span style={{ fontWeight: 600, fontSize: 16 }}>{t.name}</span><span className="sub" style={{ marginLeft: "auto", fontWeight: 600, color: scol }}>{stateTxt}</span></div>
              <div className="hd" style={{ margin: "8px 0 2px", gap: "4px 10px" }}><span className="big" style={{ fontSize: 26 }}>{cur ? tr(cur.deposit_amount) : "—"}</span><span className="sub">tiền cọc</span></div>
              <div style={{ marginTop: 6 }}>
                <span className={covCls} style={{ fontWeight: 600 }}>{cov == null ? "—" : (cur?.svc_amount == null && !t.liquidated ? "≥ " : "") + num(cov, 1) + " tháng"}</span>{" "}
                <span className="sub">cọc so với phải thu tối thiểu một tháng (chưa VAT)</span>
              </div>
              <div className="sub" style={{ marginTop: 8 }}>
                {cur ? `Phải thu tối thiểu ${tr(minBillGross(cur).total)} gồm VAT${cur.period_days ? ` mỗi kỳ ${cur.period_days} ngày` : "/tháng"}${cur.svc_amount == null ? " (chưa có phí dịch vụ)" : ""}` : "Chưa có điều khoản"}
                {ds.overdue > 0 && <b className="red"> · nợ quá hạn {tr(ds.overdue)}</b>}
              </div>
              <div style={{ marginTop: 8, textAlign: "right" }}>
                <button type="button" className="lnk" style={{ color: "#D92D20" }} onClick={(e) => { e.preventDefault(); e.stopPropagation(); void removeTenant(t.id); }}>Xóa gian hàng</button>
              </div>
            </Link>
          );
        })}
      </div>

      <Card>
        <div className="hd"><p className="h">Thời hạn hợp đồng</p><span className="sub">vạch đậm là hôm nay · bar xám đã hết hạn trước khung hiển thị</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10 }}>
          <div style={{ width: 190, flex: "none" }} />
          <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex" }}>
            {months.map((m, i) => <div key={i} className="sub" style={{ flex: "none", width: `${m.w}%`, borderLeft: "1px solid #DEE6EB", paddingLeft: 5 }}>{m.label}</div>)}
          </div>
          <div style={{ width: 110, flex: "none" }} />
        </div>
        {rows.filter((r) => r.ts.length && !r.t.liquidated).map(({ t, ts, cs }) => {
          const s = toDate(ts[0].effective_from), e = toDate(cs.end ?? ts[ts.length - 1].effective_to);
          const l = pos(s), r = pos(addDays(e, 1));
          const over = cs.state === "expired";
          const n = cs.daysLeft ?? 0;
          return (
            <div className="tl" key={t.id}>
              <div style={{ width: 190, flex: "none", fontWeight: 600 }}>{t.name}</div>
              <div style={{ flex: "1 1 auto", minWidth: 0, position: "relative", height: 20, background: "#F4F6F8", borderRadius: 5 }}>
                <div style={{ position: "absolute", top: 3, height: 14, borderRadius: 4, left: `${l}%`, width: `${Math.max(0.6, r - l)}%`, background: over ? "#98A6B2" : n <= 180 ? "#F79009" : "#0B6E7A" }} />
                <div style={{ position: "absolute", top: -2, width: 2, height: 24, background: "#0F2A3D", left: `${pos(today)}%` }} />
              </div>
              <div style={{ width: 110, flex: "none", textAlign: "right" }} className={over ? "red" : n <= 180 ? "amb" : "sub"}>{over ? `hết ${-n} ngày` : `còn ${n} ngày`}</div>
            </div>
          );
        })}
      </Card>

      <Card>
        <div className="hd"><p className="h">Điều khoản lệch chuẩn</p><span className="sub">{odd.length} điểm · chuẩn: max(MGF; %), cọc 3 × MGF, ân hạn 15 ngày, lãi 0,05%/ngày, POS</span></div>
        {odd.map((o, i) => (
          <div className="tr" key={i}><span style={{ flex: "1 1 300px", minWidth: 0 }}><b>{o.shop}</b> · {o.what}</span><span style={{ flex: "1 1 300px", minWidth: 0 }} className="amb">{o.val}</span><span className="sub" style={{ flex: "none" }}>chuẩn: {o.std}</span></div>
        ))}
      </Card>
      <div className="sub">Hôm nay {fmtDate(iso(today))}.</div>
    </main>
  );
}
