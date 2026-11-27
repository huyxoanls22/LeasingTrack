import type { ReactNode } from "react";
import type { Sev } from "../lib/domain";

export const SEV_COLOR: Record<Sev, string> = { red: "#D92D20", amber: "#F79009", gray: "#98A6B2" };
export const SEV_CLS: Record<Sev, string> = { red: "red", amber: "amb", gray: "gry" };

export function Card({ children, left, style }: { children: ReactNode; left?: string; style?: React.CSSProperties }) {
  return <div className="card" style={{ borderLeft: left ? `4px solid ${left}` : undefined, ...style }}>{children}</div>;
}

export function Kpi({ label, value, note, cls, left }: { label: string; value: ReactNode; note?: ReactNode; cls?: string; left?: string }) {
  return (
    <Card left={left} style={{ flex: "1 1 220px" }}>
      <div className="sub">{label}</div>
      <div className={`big ${cls ?? ""}`}>{value}</div>
      {note != null && <div className="sub">{note}</div>}
    </Card>
  );
}

export function Loading() {
  return <main><div className="sub">Đang tải dữ liệu…</div></main>;
}

export function ErrorBox({ msg }: { msg: string }) {
  return <main><div className="errbox"><b>Không tải được dữ liệu.</b> {msg}<div className="sub" style={{ marginTop: 6 }}>Kiểm tra: đã chạy schema.sql, email của bạn có trong bảng allowed_users, và biến môi trường VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY đúng.</div></div></main>;
}
