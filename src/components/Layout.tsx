import { NavLink, Outlet } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/store";
import { ErrorBox, Loading } from "./ui";

const LINKS: [string, string][] = [
  ["/", "Hôm nay"], ["/gian-hang", "Gian hàng"], ["/cong-no", "Công nợ"], ["/nhap-lieu", "Nhập liệu"], ["/bien-ban", "Lập biên bản"],
];

export default function Layout() {
  const { loading, error, data } = useData();
  return (
    <>
      <div className="nav">
        <b>Theo dõi cho thuê</b>
        <nav style={{ display: "flex", flexWrap: "wrap", gap: "4px 20px" }}>
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => "nv" + (isActive ? " active" : "")}>{label}</NavLink>
          ))}
        </nav>
        <button className="out" onClick={() => void supabase.auth.signOut()}>Đăng xuất</button>
      </div>
      {error ? <ErrorBox msg={error} /> : loading && data.tenants.length === 0 ? <Loading /> : <Outlet />}
    </>
  );
}
