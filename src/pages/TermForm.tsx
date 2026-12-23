import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { addDays, iso, toDate } from "../lib/domain";
import { parseDate, parseMoney, parseNum } from "../lib/format";
import type { Term } from "../lib/types";

interface Props {
  tenantId: string;
  terms: Term[]; // đã sắp theo effective_from
  base?: Term; // sửa dòng này; nếu không có thì thêm dòng mới (phụ lục)
  onDone: () => void;
  onCancel: () => void;
}

const field = (v: number | null | undefined): string => (v == null ? "" : String(v));

export default function TermForm({ tenantId, terms, base, onDone, onCancel }: Props) {
  const editing = Boolean(base && terms.some((t) => t.id === base.id));
  const seed = base ?? terms[terms.length - 1];
  const [label, setLabel] = useState(editing ? seed?.label ?? "" : "");
  const [kind, setKind] = useState<Term["kind"]>(editing ? seed!.kind : "annex");
  const [from, setFrom] = useState(editing ? seed!.effective_from : "");
  const [to, setTo] = useState(editing ? seed!.effective_to : "");
  const [area, setArea] = useState(field(seed?.area));
  const [struct, setStruct] = useState<Term["price_structure"]>(seed?.price_structure ?? "max");
  const [mgf, setMgf] = useState(field(seed?.mgf_amount));
  const [mgfUnit, setMgfUnit] = useState<Term["mgf_unit"]>(seed?.mgf_unit ?? "per_m2");
  const [pct, setPct] = useState(field(seed?.pct));
  const [svc, setSvc] = useState(field(seed?.svc_amount));
  const [svcUnit, setSvcUnit] = useState<Term["svc_unit"]>(seed?.svc_unit ?? "per_m2");
  const [svcPct, setSvcPct] = useState(field(seed?.svc_pct));
  const [staff, setStaff] = useState(field(seed?.staff_fee));
  const [storage, setStorage] = useState(field(seed?.storage_fee));
  const [dep, setDep] = useState(field(seed?.deposit_amount));
  const [waive, setWaive] = useState(seed?.mgf_waive_to ?? "");
  const [grace, setGrace] = useState(field(seed?.grace_days ?? 15));
  const [interest, setInterest] = useState(field(seed?.late_interest_pct ?? 0.05));
  const [note, setNote] = useState(seed?.note ?? "");
  const [file, setFile] = useState(editing ? seed?.source_file ?? "" : "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const num = (s: string, d = 0) => (s.trim() === "" ? d : parseNum(s));
  const money = (s: string) => (s.trim() === "" ? 0 : parseMoney(s));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const f = parseDate(from) ?? (/^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null);
    const t = parseDate(to) ?? (/^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null);
    if (!label.trim()) return setErr("Nhập tên văn bản (VD: Hợp đồng, Phụ lục 2)");
    if (!f || !t) return setErr("Ngày hiệu lực sai định dạng (dd/mm/yyyy)");
    if (t < f) return setErr("Ngày kết thúc trước ngày bắt đầu");
    const w = waive.trim() ? parseDate(waive) ?? (/^\d{4}-\d{2}-\d{2}$/.test(waive) ? waive : null) : null;
    if (waive.trim() && !w) return setErr("Ngày miễn MGF sai định dạng");
    const bad = ([["MGF", mgf], ["Phí dịch vụ", svc], ["Phí nhân sự", staff], ["Thuê kho", storage], ["Tiền cọc", dep]] as const)
      .filter(([, s]) => Number.isNaN(money(s))).map(([n]) => n);
    if (bad.length) return setErr("Không đọc được số tiền ở ô: " + bad.join(", "));
    const a = num(area), m = money(mgf), p = num(pct);
    if (!(a > 0)) return setErr("Diện tích phải lớn hơn 0");
    if (struct !== "pct" && !(m > 0)) return setErr("Nhập giá thuê tối thiểu (MGF)");
    if (struct !== "fixed" && !(p > 0)) return setErr("Nhập % doanh thu");
    const dp = money(dep);
    const depMonths = m > 0 ? Number((dp / (mgfUnit === "fixed" ? m : m * a)).toFixed(7)) : 0;

    const row = {
      tenant_id: tenantId, kind, label: label.trim(), effective_from: f, effective_to: t, area: a, price_structure: struct,
      mgf_amount: m, mgf_unit: mgfUnit, pct: p, svc_amount: svc.trim() === "" ? null : money(svc), svc_unit: svcUnit, svc_pct: num(svcPct),
      staff_fee: money(staff), storage_fee: money(storage), deposit_amount: dp, deposit_months: depMonths, mgf_waive_to: w,
      grace_days: num(grace, 15), late_interest_pct: num(interest, 0.05), note: note.trim() || null, source_file: file.trim() || null,
    };

    setBusy(true);
    try {
      if (editing && base) {
        const { error } = await supabase.from("contract_terms").update(row).eq("id", base.id);
        if (error) throw new Error(error.message);
      } else {
        // Thêm văn bản mới: đóng dòng đang chạy tại ngày hiệu lực − 1, không ghi đè điều khoản cũ
        const overlap = terms.filter((x) => x.effective_from < f && x.effective_to >= f);
        for (const o of overlap) {
          const { error } = await supabase.from("contract_terms").update({ effective_to: iso(addDays(toDate(f), -1)) }).eq("id", o.id);
          if (error) throw new Error(error.message);
        }
        const { error } = await supabase.from("contract_terms").insert(row);
        if (error) throw new Error(error.message);
      }
      onDone();
    } catch (er) {
      setErr(er instanceof Error ? er.message : String(er));
    } finally {
      setBusy(false);
    }
  };

  const L = (id: string, text: string, el: React.ReactNode) => (
    <div style={{ flex: "1 1 200px", minWidth: 0 }}><label className="lb" htmlFor={id}>{text}</label>{el}</div>
  );

  return (
    <form onSubmit={submit} className="card" style={{ display: "flex", flexDirection: "column", gap: 14, borderLeft: "4px solid #0B6E7A" }}>
      <p className="h">{editing ? `Sửa: ${seed?.label}` : "Thêm hợp đồng / phụ lục"}</p>
      {!editing && <div className="sub">Điều khoản cũ được giữ nguyên, chỉ rút ngày kết thúc về trước ngày hiệu lực mới. Các ô đã điền sẵn theo điều khoản gần nhất, sửa phần thay đổi.</div>}
      <div className="row">
        {L("tl", "Tên văn bản", <input id="tl" className="in" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Phụ lục 2" />)}
        {L("tk", "Loại", <select id="tk" className="in" value={kind} onChange={(e) => setKind(e.target.value as Term["kind"])}><option value="contract">Hợp đồng</option><option value="annex">Phụ lục</option></select>)}
        {L("tf", "Hiệu lực từ", <input id="tf" className="in" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="dd/mm/yyyy" />)}
        {L("tt", "Đến hết", <input id="tt" className="in" value={to} onChange={(e) => setTo(e.target.value)} placeholder="dd/mm/yyyy" />)}
      </div>
      <div className="row">
        {L("ta", "Diện tích tính phí (m²)", <input id="ta" className="in" inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} />)}
        {L("ts", "Cấu trúc tiền thuê", <select id="ts" className="in" value={struct} onChange={(e) => setStruct(e.target.value as Term["price_structure"])}><option value="max">Lớn hơn giữa MGF và % doanh thu</option><option value="fixed">Cố định (MGF)</option><option value="pct">Chỉ % doanh thu</option></select>)}
        {L("tm", "MGF", <input id="tm" className="in" inputMode="decimal" value={mgf} onChange={(e) => setMgf(e.target.value)} />)}
        {L("tmu", "Đơn vị MGF", <select id="tmu" className="in" value={mgfUnit} onChange={(e) => setMgfUnit(e.target.value as Term["mgf_unit"])}><option value="per_m2">đồng/m²/tháng</option><option value="fixed">đồng/tháng (cả gian)</option></select>)}
        {L("tp", "% doanh thu", <input id="tp" className="in" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />)}
      </div>
      <div className="row">
        {L("tv", "Phí dịch vụ (để trống nếu chưa biết)", <input id="tv" className="in" inputMode="decimal" value={svc} onChange={(e) => setSvc(e.target.value)} />)}
        {L("tvu", "Đơn vị phí dịch vụ", <select id="tvu" className="in" value={svcUnit} onChange={(e) => setSvcUnit(e.target.value as Term["svc_unit"])}><option value="per_m2">đồng/m²/tháng</option><option value="fixed">đồng/tháng</option></select>)}
        {L("tvp", "% doanh thu cộng vào phí DV", <input id="tvp" className="in" inputMode="decimal" value={svcPct} onChange={(e) => setSvcPct(e.target.value)} />)}
        {L("tst", "Phí nhân sự/tư vấn (đ/tháng, chưa VAT)", <input id="tst" className="in" inputMode="decimal" value={staff} onChange={(e) => setStaff(e.target.value)} />)}
        {L("tsg", "Thuê kho (đ/tháng)", <input id="tsg" className="in" inputMode="decimal" value={storage} onChange={(e) => setStorage(e.target.value)} />)}
      </div>
      <div className="row">
        {L("td", "Tiền cọc (đồng)", <input id="td" className="in" inputMode="decimal" value={dep} onChange={(e) => setDep(e.target.value)} />)}
        {L("tw", "Miễn MGF đến", <input id="tw" className="in" value={waive} onChange={(e) => setWaive(e.target.value)} placeholder="dd/mm/yyyy, bỏ trống nếu không" />)}
        {L("tg", "Ân hạn (ngày)", <input id="tg" className="in" inputMode="numeric" value={grace} onChange={(e) => setGrace(e.target.value)} />)}
        {L("ti", "Lãi chậm trả (%/ngày)", <input id="ti" className="in" inputMode="decimal" value={interest} onChange={(e) => setInterest(e.target.value)} />)}
      </div>
      <div className="row">
        {L("tn", "Ghi chú điều khoản đặc biệt", <input id="tn" className="in" value={note} onChange={(e) => setNote(e.target.value)} />)}
        {L("tfl", "File nguồn", <input id="tfl" className="in" value={file} onChange={(e) => setFile(e.target.value)} />)}
      </div>
      {err && <div className="errbox">{err}</div>}
      <div style={{ display: "flex", gap: 10 }}>
        <button className="bt" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" className="bs" onClick={onCancel}>Hủy</button>
      </div>
    </form>
  );
}
