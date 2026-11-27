import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import type { Data, Invoice, Penalty, Revenue, Tenant, Term } from "./types";
import { todayUTC } from "./domain";

const EMPTY: Data = { tenants: [], terms: [], invoices: [], penalties: [], revenue: [] };

interface Ctx {
  data: Data;
  loading: boolean;
  error: string | null;
  today: Date;
  reload: () => Promise<void>;
}
const C = createContext<Ctx | null>(null);

async function fetchAll<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select("*").order(order, { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const n = (v: unknown): number => (v == null ? 0 : Number(v));

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const today = useMemo(() => todayUTC(), []);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [tenants, terms, invoices, penalties, revenue] = await Promise.all([
        fetchAll<Tenant>("tenants", "name"),
        fetchAll<Term>("contract_terms", "effective_from"),
        fetchAll<Invoice>("invoices", "due_on"),
        fetchAll<Penalty>("penalties", "occurred_at"),
        fetchAll<Revenue>("revenue", "period"),
      ]);
      // Postgres numeric về dạng chuỗi qua PostgREST, ép sang số
      setData({
        tenants,
        terms: terms.map((t) => ({
          ...t, area: n(t.area), mgf_amount: n(t.mgf_amount), pct: n(t.pct), svc_amount: t.svc_amount == null ? null : n(t.svc_amount), svc_pct: n(t.svc_pct),
          staff_fee: n(t.staff_fee), storage_fee: n(t.storage_fee), deposit_amount: n(t.deposit_amount), deposit_months: n(t.deposit_months),
          late_interest_pct: n(t.late_interest_pct), grace_days: n(t.grace_days), confirm_items: t.confirm_items ?? [],
        })),
        invoices: invoices.map((i) => ({ ...i, amount: n(i.amount), paid_amount: n(i.paid_amount) })),
        penalties: penalties.map((p) => ({ ...p, amount: n(p.amount), level: n(p.level) })),
        revenue: revenue.map((r) => ({ ...r, amount: n(r.amount) })),
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return <C.Provider value={{ data, loading, error, today, reload }}>{children}</C.Provider>;
}

export function useData(): Ctx {
  const c = useContext(C);
  if (!c) throw new Error("useData ngoài DataProvider");
  return c;
}
