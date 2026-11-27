-- Theo dõi cho thuê · schema Supabase
-- Chạy toàn bộ file này trong Supabase -> SQL Editor (một lần).
-- Truy cập: chỉ email nằm trong bảng allowed_users mới đọc/ghi được dữ liệu (RLS).

-- 1. Danh sách email được phép -------------------------------------------------
create table if not exists public.allowed_users (
  email text primary key
);
alter table public.allowed_users enable row level security;
-- Không tạo policy nào: client không đọc được bảng này. Chỉ hàm is_allowed() bên dưới đọc nó.

create or replace function public.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_allowed() from public;
grant execute on function public.is_allowed() to authenticated;

-- 2. Gian hàng -----------------------------------------------------------------
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  legal_name text,
  liquidated boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);

-- 3. Dòng điều khoản có hiệu lực theo thời gian (hợp đồng gốc hoặc phụ lục) ------
-- Phụ lục thêm một dòng mới, không ghi đè dòng cũ.
create table if not exists public.contract_terms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null default 'contract' check (kind in ('contract', 'annex')),
  label text not null default '',
  effective_from date not null,
  effective_to date not null,
  area numeric not null default 0,                 -- diện tích tính phí (m2)
  area_note text,
  price_structure text not null default 'max' check (price_structure in ('max', 'fixed', 'pct')),
  mgf_amount numeric not null default 0,           -- đ/m2/tháng hoặc đ/tháng tuỳ mgf_unit
  mgf_unit text not null default 'per_m2' check (mgf_unit in ('per_m2', 'fixed')),
  pct numeric not null default 0,                  -- % doanh thu
  growth_tiers jsonb,                              -- [[30,14],[20,15],[10,17],[-1000,18]]: tăng trưởng tối thiểu % → tỷ lệ %
  tiers jsonb,                                     -- {"2026-10": [[350000000,14],[300000000,16],[0,18]], ...}
  svc_amount numeric,                              -- null = chưa rõ
  svc_unit text not null default 'per_m2' check (svc_unit in ('per_m2', 'fixed')),
  svc_pct numeric not null default 0,              -- % doanh thu cộng vào phí dịch vụ
  staff_fee numeric not null default 0,            -- phí nhân sự / tư vấn (đ/tháng)
  storage_fee numeric not null default 0,          -- thuê kho (đ/tháng)
  deposit_amount numeric not null default 0,
  deposit_months numeric not null default 3,
  mgf_waive_to date,                               -- miễn MGF đến hết ngày này
  grace_days int not null default 15,
  late_interest_pct numeric not null default 0.05, -- % mỗi ngày
  revenue_source text not null default 'pos',
  early_termination text not null default 'lwv',
  period_days int,                                 -- kỳ quyết toán đặc biệt (vd 25 ngày); null = theo tháng
  note text,
  source_file text,
  confirm_items text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (effective_to >= effective_from)
);
-- Nếu bảng đã tạo từ bản schema cũ: thêm cột mới (chạy lại an toàn)
alter table public.contract_terms add column if not exists growth_tiers jsonb;
create index if not exists contract_terms_tenant_idx on public.contract_terms (tenant_id, effective_from);

-- 4. Sổ công nợ Leasing: một dòng một hóa đơn ------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_no text not null,
  period text not null,                            -- 'YYYY-MM'
  fee_type text not null check (fee_type in ('rent', 'service', 'staff', 'storage', 'utility', 'other')),
  direction text not null default 'thu' check (direction in ('thu', 'tra')),
  amount numeric not null,                         -- đã gồm VAT
  issued_on date,
  due_on date not null,
  paid_amount numeric not null default 0,
  paid_on date,
  note text,
  created_at timestamptz not null default now(),
  unique (tenant_id, invoice_no, fee_type)
);
create index if not exists invoices_tenant_idx on public.invoices (tenant_id, due_on);

-- 5. Biên bản phạt / phát sinh: cộng vào công nợ tháng ---------------------------
create table if not exists public.penalties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null,
  violation_code text not null,
  description text,
  level int not null default 1,
  amount numeric not null default 0,               -- số phạt (đồng)
  due_on date,
  paid boolean not null default false,
  paid_on date,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists penalties_tenant_idx on public.penalties (tenant_id, occurred_at);

-- 6. Doanh thu tháng của gian hàng (chưa VAT) -------------------------------------
create table if not exists public.revenue (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period text not null,                            -- 'YYYY-MM'
  amount numeric not null,
  source text,
  created_at timestamptz not null default now(),
  unique (tenant_id, period)
);

-- 7. RLS: chỉ người trong allowed_users ------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['tenants', 'contract_terms', 'invoices', 'penalties', 'revenue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_allowed', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_allowed()) with check (public.is_allowed())',
      t || '_allowed', t
    );
  end loop;
end $$;

-- 8. Thêm người dùng (thay email) -----------------------------------------------
-- Tạo tài khoản ở Authentication -> Users -> Add user (tắt đăng ký công khai ở Authentication -> Sign In / Providers),
-- rồi thêm email đó vào danh sách được phép:
-- insert into public.allowed_users (email) values ('ten@congty.com');
