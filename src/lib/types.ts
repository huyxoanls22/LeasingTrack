export type Tiers = Record<string, [number, number][]>; // "YYYY-MM" -> [[ngưỡng doanh thu, %], ...] giảm dần

export interface Tenant {
  id: string;
  code: string;
  name: string;
  legal_name: string | null;
  liquidated: boolean;
  notes: string | null;
}

export interface Term {
  id: string;
  tenant_id: string;
  kind: "contract" | "annex";
  label: string;
  effective_from: string; // YYYY-MM-DD
  effective_to: string;
  area: number;
  area_note: string | null;
  price_structure: "max" | "fixed" | "pct";
  mgf_amount: number;
  mgf_unit: "per_m2" | "fixed";
  pct: number;
  tiers: Tiers | null;
  growth_tiers: [number, number][] | null; // [[tăng trưởng tối thiểu %, tỷ lệ %], ...] giảm dần
  svc_amount: number | null;
  svc_unit: "per_m2" | "fixed";
  svc_pct: number;
  staff_fee: number;
  storage_fee: number;
  deposit_amount: number;
  deposit_months: number;
  mgf_waive_to: string | null;
  grace_days: number;
  late_interest_pct: number;
  revenue_source: string;
  early_termination: string;
  period_days: number | null;
  note: string | null;
  source_file: string | null;
  confirm_items: string[];
}

export type FeeType = "rent" | "service" | "staff" | "storage" | "utility" | "other";

export interface Invoice {
  id: string;
  tenant_id: string;
  invoice_no: string;
  period: string; // YYYY-MM
  fee_type: FeeType;
  direction: "thu" | "tra";
  amount: number; // đã gồm VAT
  issued_on: string | null;
  due_on: string;
  paid_amount: number;
  paid_on: string | null;
  note: string | null;
}

export interface Penalty {
  id: string;
  tenant_id: string;
  occurred_at: string;
  violation_code: string;
  description: string | null;
  level: number;
  amount: number;
  due_on: string | null;
  paid: boolean;
  paid_on: string | null;
}

export interface Revenue {
  id: string;
  tenant_id: string;
  period: string;
  amount: number;
  source: string | null;
}

export interface Data {
  tenants: Tenant[];
  terms: Term[];
  invoices: Invoice[];
  penalties: Penalty[];
  revenue: Revenue[];
}
