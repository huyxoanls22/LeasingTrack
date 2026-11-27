import { useState, type FormEvent } from "react";
import { configured, supabase } from "../lib/supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setMsg("Đăng nhập không thành công: " + error.message);
    setBusy(false);
  };

  return (
    <div className="login">
      <h1 style={{ marginBottom: 6 }}>Theo dõi cho thuê</h1>
      <div className="sub" style={{ marginBottom: 20 }}>Chỉ dành cho team Leasing. Tài khoản do quản trị tạo, không tự đăng ký.</div>
      {!configured && (
        <div className="errbox" style={{ marginBottom: 16 }}>
          Chưa cấu hình Supabase. Đặt biến môi trường VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY (xem README).
        </div>
      )}
      <form onSubmit={submit} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div><label className="lb" htmlFor="em">Email</label><input id="em" className="in" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="lb" htmlFor="pw">Mật khẩu</label><input id="pw" className="in" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        {msg && <div className="errbox">{msg}</div>}
        <button className="bt" disabled={busy || !configured}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
      </form>
    </div>
  );
}
