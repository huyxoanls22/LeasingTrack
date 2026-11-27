import { useState, type ChangeEvent } from "react";
import Papa from "papaparse";
import readXlsxFile from "read-excel-file";
import { useData } from "../lib/store";
import { supabase } from "../lib/supabase";
import {
  LEDGER_COLS, REVENUE_COLS, ledgerTemplateCsv, revenueTemplateCsv, validateLedger, validateRevenue,
  type LedgerRow, type RevenueRow, type RowError,
} from "../lib/ledger";
import { vnd } from "../lib/format";
import { Card } from "../components/ui";

type Kind = "ledger" | "revenue";
const MAX_BYTES = 5 * 1024 * 1024;

async function readFile(f: File): Promise<Record<string, unknown>[]> {
  if (f.size > MAX_BYTES) throw new Error("File lớn hơn 5 MB, tách nhỏ rồi nạp lại");
  const name = f.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const rows = await readXlsxFile(f);
    if (!rows.length) return [];
    const head = rows[0].map((c) => String(c ?? ""));
    return rows.slice(1).map((r) => {
      const o: Record<string, unknown> = {};
      head.forEach((h, i) => { o[h] = r[i] instanceof Date ? (r[i] as Date).toISOString().slice(0, 10) : r[i] ?? ""; });
      return o;
    });
  }
  if (name.endsWith(".csv")) {
    const text = await f.text();
    const res = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true });
    return res.data;
  }
  throw new Error("Chỉ nhận .csv hoặc .xlsx");
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export default function Import() {
  const { data, reload } = useData();
  const [kind, setKind] = useState<Kind>("ledger");
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [rev, setRev] = useState<RevenueRow[]>([]);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [fileName, setFileName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => { setLedger([]); setRev([]); setErrors([]); setFileName(""); setMsg(null); };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    reset();
    try {
      const rows = await readFile(f);
      setFileName(f.name);
      if (kind === "ledger") {
        const r = validateLedger(rows, data.tenants);
        setLedger(r.ok); setErrors(r.errors);
      } else {
        const r = validateRevenue(rows, data.tenants);
        setRev(r.ok); setErrors(r.errors);
      }
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const commit = async () => {
    setBusy(true); setMsg(null);
    try {
      if (kind === "ledger") {
        const payload = ledger.map(({ tenant_name: _n, ...r }) => r);
        for (let i = 0; i < payload.length; i += 500) {
          const { error } = await supabase.from("invoices").upsert(payload.slice(i, i + 500), { onConflict: "tenant_id,invoice_no,fee_type" });
          if (error) throw new Error(error.message);
        }
        setMsg({ ok: true, text: `Đã ghi ${payload.length} dòng sổ công nợ (dòng trùng số hóa đơn + loại phí được cập nhật).` });
        setLedger([]);
      } else {
        const payload = rev.map(({ tenant_name: _n, ...r }) => ({ ...r, source: "nhập tay" }));
        const { error } = await supabase.from("revenue").upsert(payload, { onConflict: "tenant_id,period" });
        if (error) throw new Error(error.message);
        setMsg({ ok: true, text: `Đã ghi ${payload.length} kỳ doanh thu.` });
        setRev([]);
      }
      setFileName("");
      await reload();
    } catch (err) {
      setMsg({ ok: false, text: "Ghi không thành công, chưa có dòng nào được xác nhận: " + (err instanceof Error ? err.message : String(err)) });
    } finally {
      setBusy(false);
    }
  };

  const okCount = kind === "ledger" ? ledger.length : rev.length;

  return (
    <main>
      <div className="hd"><h1>Nhập liệu</h1><span className="sub">sổ công nợ Leasing và doanh thu gian hàng · CSV hoặc Excel</span></div>
      <Card>
        <div className="pick" role="tablist">
          <button className={"cp" + (kind === "ledger" ? " on" : "")} onClick={() => { setKind("ledger"); reset(); }}>Sổ công nợ</button>
          <button className={"cp" + (kind === "revenue" ? " on" : "")} onClick={() => { setKind("revenue"); reset(); }}>Doanh thu gian hàng</button>
        </div>
        <div className="sub" style={{ marginTop: 12 }}>
          Cột bắt buộc: <b>{(kind === "ledger" ? LEDGER_COLS.slice(0, 8) : REVENUE_COLS).join(" · ")}</b>
          {kind === "ledger" && <> · tùy chọn: Đã thu, Ngày thu, Ghi chú. Số tiền gồm VAT. Phạt không nhập ở đây, vào Lập biên bản.</>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14, alignItems: "center" }}>
          <label className="bt" style={{ display: "inline-flex", alignItems: "center", cursor: "pointer" }}>
            Chọn file<input type="file" accept=".csv,.xlsx" onChange={onFile} style={{ display: "none" }} />
          </label>
          <button className="bs" onClick={() => download(kind === "ledger" ? "mau-so-cong-no.csv" : "mau-doanh-thu.csv", kind === "ledger" ? ledgerTemplateCsv() : revenueTemplateCsv())}>Tải file mẫu</button>
          {fileName && <span className="sub">{fileName}</span>}
        </div>
      </Card>

      {msg && <div className={msg.ok ? "okbox" : "errbox"}>{msg.text}</div>}

      {errors.length > 0 && (
        <Card left="#D92D20">
          <p className="h">{errors.length} dòng lỗi, sẽ không được ghi</p>
          <div className="sub">Sửa trong file rồi chọn lại, hoặc ghi phần hợp lệ trước.</div>
          {errors.slice(0, 50).map((er, i) => <div className="tr" key={i}><b style={{ flex: "none", width: 70 }}>Dòng {er.line}</b><span>{er.msg}</span></div>)}
          {errors.length > 50 && <div className="sub">… và {errors.length - 50} lỗi nữa</div>}
        </Card>
      )}

      {okCount > 0 && (
        <Card>
          <div className="hd"><p className="h">{okCount} dòng hợp lệ</p>
            <button className="bt" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => void commit()}>{busy ? "Đang ghi…" : `Ghi ${okCount} dòng`}</button>
          </div>
          <div style={{ overflowX: "auto" }}>
            {kind === "ledger" ? (
              <table className="t">
                <thead><tr><th>Gian hàng</th><th>Hóa đơn</th><th>Kỳ</th><th>Loại</th><th>Chiều</th><th className="r">Số tiền</th><th>Hạn</th><th className="r">Đã thu</th></tr></thead>
                <tbody>{ledger.slice(0, 100).map((r, i) => (
                  <tr key={i}><td>{r.tenant_name}</td><td>{r.invoice_no}</td><td>{r.period}</td><td>{r.fee_type}</td><td>{r.direction}</td><td className="r">{vnd(r.amount)}</td><td>{r.due_on}</td><td className="r">{vnd(r.paid_amount)}</td></tr>
                ))}</tbody>
              </table>
            ) : (
              <table className="t">
                <thead><tr><th>Gian hàng</th><th>Kỳ</th><th className="r">Doanh thu chưa VAT</th></tr></thead>
                <tbody>{rev.slice(0, 100).map((r, i) => <tr key={i}><td>{r.tenant_name}</td><td>{r.period}</td><td className="r">{vnd(r.amount)}</td></tr>)}</tbody>
              </table>
            )}
          </div>
          {okCount > 100 && <div className="sub">Hiển thị 100 dòng đầu.</div>}
        </Card>
      )}
    </main>
  );
}
