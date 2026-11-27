import { useMemo, useState, type FormEvent } from "react";
import { useData } from "../lib/store";
import { supabase } from "../lib/supabase";
import { VIOLATIONS, amountFor, violationByCode } from "../lib/penalties";
import { nextLevel, penaltyDue } from "../lib/domain";
import { fmtDate, parseNum, vnd } from "../lib/format";
import { Card } from "../components/ui";

export default function Minutes() {
  const { data, today, reload } = useData();
  const live = data.tenants.filter((t) => !t.liquidated);
  const [tenantId, setTenantId] = useState("");
  const [code, setCode] = useState(VIOLATIONS[0].code);
  const [date, setDate] = useState(today.toISOString().slice(0, 10));
  const [desc, setDesc] = useState("");
  const [manual, setManual] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const v = violationByCode(code)!;
  const level = tenantId ? nextLevel(data.penalties, tenantId, code) : 1;
  const catalog = amountFor(v, level);
  const amount = code === "other" ? (manual === "" ? 0 : parseNum(manual)) : catalog;
  const lvIdx = Math.min(level, 3) - 1;

  const history = useMemo(
    () => [...data.penalties].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
    [data.penalties],
  );
  const names = new Map(data.tenants.map((t) => [t.id, t.name]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!tenantId) return setMsg({ ok: false, text: "Chọn gian hàng" });
    if (!isFinite(amount) || amount < 0) return setMsg({ ok: false, text: "Mức phạt không hợp lệ" });
    setBusy(true); setMsg(null);
    const { error } = await supabase.from("penalties").insert({
      tenant_id: tenantId, occurred_at: date, violation_code: code, description: desc.trim() || null, level, amount,
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: amount > 0 ? `Đã lập biên bản lần ${level}, phạt ${vnd(amount)} đ, cộng vào công nợ tháng sau.` : `Đã lập biên bản lần ${level}, chỉ nhắc nhở (không phạt tiền).` });
    setDesc(""); setManual("");
    await reload();
  };

  const togglePaid = async (id: string, paid: boolean) => {
    const { error } = await supabase.from("penalties").update({ paid, paid_on: paid ? today.toISOString().slice(0, 10) : null }).eq("id", id);
    if (error) setMsg({ ok: false, text: error.message });
    await reload();
  };

  return (
    <main>
      <div className="hd"><h1>Lập biên bản vi phạm</h1><span className="sub">phạt do Leasing thu, cộng vào công nợ tháng sau, hạn ngày 15</span></div>
      <div className="notice">
        <b>Cần soát:</b> mức phạt đọc từ bản quét Nội quy gian hàng 2025 (OCR), chưa đối chiếu bản gốc. Nội quy không nói lần 1/2/3 đếm theo tháng hay cả thời hạn hợp đồng; hệ thống đang đếm cộng dồn theo gian hàng và loại vi phạm.
      </div>
      <form onSubmit={submit} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="two">
          <div><label className="lb" htmlFor="mt">Gian hàng</label>
            <select id="mt" className="in" value={tenantId} onChange={(e) => setTenantId(e.target.value)} required>
              <option value="">Chọn…</option>{live.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></div>
          <div><label className="lb" htmlFor="md">Ngày vi phạm</label><input id="md" className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></div>
        </div>
        <div><label className="lb" htmlFor="mv">Loại vi phạm</label>
          <select id="mv" className="in" value={code} onChange={(e) => setCode(e.target.value)}>
            {VIOLATIONS.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
          </select></div>
        {code === "other" && <div><label className="lb" htmlFor="mm">Mức phạt (đồng)</label><input id="mm" className="in" inputMode="numeric" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="0 = chỉ nhắc nhở" /></div>}
        <div><label className="lb" htmlFor="ms">Mô tả, số biên bản</label><input id="ms" className="in" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="VD: BB số 12/2026, đóng cửa lúc 21:30" /></div>
        <div className="card" style={{ background: "#F4F6F8" }}>
          <div className="hd"><b>Lần thứ {level}</b><span className="sub">{tenantId ? "đã lập " + (level - 1) + " lần cùng loại" : "chọn gian hàng để tính lần"}</span></div>
          <div className="big" style={{ fontSize: 26 }}>{amount > 0 ? vnd(amount) + " đ" : "Không phạt tiền"}</div>
          <div className="sub">{v.action[lvIdx]}</div>
          <div className="sub" style={{ marginTop: 4 }}>Hạn nộp dự kiến {fmtDate(penaltyDue({ occurred_at: date, due_on: null } as never))}</div>
        </div>
        {msg && <div className={msg.ok ? "okbox" : "errbox"}>{msg.text}</div>}
        <div><button className="bt" disabled={busy}>{busy ? "Đang lưu…" : "Lưu biên bản"}</button></div>
      </form>

      <Card>
        <p className="h">Biên bản đã lập</p>
        {history.length === 0 && <div className="sub" style={{ paddingTop: 10 }}>Chưa có biên bản.</div>}
        {history.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table className="t">
              <thead><tr><th>Ngày</th><th>Gian hàng</th><th>Vi phạm</th><th className="r">Lần</th><th className="r">Phạt</th><th>Hạn</th><th>Đã thu</th></tr></thead>
              <tbody>{history.map((p) => (
                <tr key={p.id}>
                  <td>{fmtDate(p.occurred_at)}</td><td>{names.get(p.tenant_id)}</td>
                  <td>{violationByCode(p.violation_code)?.label ?? p.violation_code}{p.description ? <div className="sub">{p.description}</div> : null}</td>
                  <td className="r">{p.level}</td><td className="r">{vnd(p.amount)}</td><td>{fmtDate(penaltyDue(p))}</td>
                  <td>{p.amount > 0 ? <label><input type="checkbox" checked={p.paid} onChange={(e) => void togglePaid(p.id, e.target.checked)} /> {p.paid ? "đã thu" : "chưa"}</label> : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
    </main>
  );
}
