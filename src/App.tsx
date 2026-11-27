import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { DataProvider } from "./lib/store";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Today from "./pages/Today";
import Tenants from "./pages/Tenants";
import TenantDetail from "./pages/TenantDetail";
import Debt from "./pages/Debt";
import Import from "./pages/Import";
import Minutes from "./pages/Minutes";

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (!session) return <Login />;

  return (
    <DataProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Today />} />
            <Route path="gian-hang" element={<Tenants />} />
            <Route path="gian-hang/:id" element={<TenantDetail />} />
            <Route path="cong-no" element={<Debt />} />
            <Route path="nhap-lieu" element={<Import />} />
            <Route path="bien-ban" element={<Minutes />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </DataProvider>
  );
}
