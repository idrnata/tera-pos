-- Tera PostgreSQL / Supabase Migration Blueprint
-- Jalankan di Supabase SQL Editor saat bermigrasi dari Firebase ke Supabase.
-- Skema ini selaras dengan src/types/models.ts dan src/lib/backend/types.ts.

create extension if not exists "pgcrypto";

-- 1. Profil Pemilik
create table if not exists public.user_profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 120),
  email text,
  photo_url text,
  active_business_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Profil Usaha Multi-Tenant
create table if not exists public.businesses (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_code text unique not null check (business_code ~ '^[a-z0-9][a-z0-9\-]{1,30}[a-z0-9]$'),
  name text not null check (char_length(name) between 1 and 120),
  category text,
  address text,
  phone text,
  npwp text,
  bank_info text,
  receipt_footer text,
  timezone text not null default 'Asia/Jakarta' check (timezone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  tax_enabled boolean not null default false,
  tax_label text not null default 'PPN',
  tax_rate numeric(6,2) not null default 11 check (tax_rate >= 0 and tax_rate <= 100),
  tax_mode text not null default 'exclusive' check (tax_mode in ('exclusive', 'inclusive')),
  service_enabled boolean not null default false,
  service_label text default 'Biaya Layanan',
  service_rate numeric(6,2) default 0,
  service_taxable boolean default false,
  pph_enabled boolean not null default false,
  pph_label text default 'PPh 23',
  pph_rate numeric(6,2) default 2,
  rounding_enabled boolean default false,
  rounding_step integer default 100,
  allow_stack_discount boolean default true,
  enable_order_status boolean default true,
  enable_invoices boolean default true,
  enable_shifts boolean default true,
  enable_pass_through boolean default false,
  order_statuses jsonb not null default '["Masuk","Diproses","Siap Ambil","Selesai"]'::jsonb,
  prefix_sale text default 'SL',
  prefix_order text default 'ORD',
  prefix_invoice text default 'INV',
  prefix_quotation text default 'QUO',
  next_sequence integer not null default 1,
  manager_pin_hash text,
  qris_static_payload text,
  qris_merchant_name text,
  qris_merchant_city text,
  qris_fee_enabled boolean default false,
  qris_fee_type text default 'fixed' check (qris_fee_type in ('fixed', 'percentage')),
  qris_fee_value numeric(14,2) default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Keanggotaan Tim (User ID + Password per Role tanpa email asli)
-- Akun Supabase Auth dibuat dengan synthetic email: <username>.<business_code>@staff.tera.internal
create table if not exists public.business_members (
  id text primary key,
  auth_uid uuid unique not null references auth.users(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_code text not null,
  username text not null check (username ~ '^[a-z0-9._-]{3,32}$'),
  name text not null check (char_length(name) between 1 and 120),
  role text not null check (role in ('owner', 'admin', 'cashier', 'staff', 'customer')),
  max_discount_percent numeric(5,2) not null default 0 check (max_discount_percent >= 0 and max_discount_percent <= 100),
  can_view_hpp boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, username)
);

-- 4. Katalog Item (Barang, Komponen, Jasa)
create table if not exists public.catalog_items (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text,
  mode text not null check (mode in ('direct', 'recipe', 'service')),
  unit text not null,
  allow_decimal boolean default false,
  min_order numeric(14,4) default 1,
  buy_unit text,
  buy_to_base_factor numeric(14,4),
  barcode text,
  price numeric(16,2) not null default 0,
  hpp numeric(16,2) not null default 0,
  manual_hpp boolean default false,
  stock numeric(16,4) default 0,
  min_stock numeric(16,4) default 0,
  yield_percent numeric(6,2),
  direct_cost numeric(16,2),
  taxable boolean default true,
  discountable boolean default true,
  pph_applicable boolean default false,
  is_pass_through boolean default false,
  active boolean not null default true,
  variants jsonb not null default '[]'::jsonb,
  price_tiers jsonb not null default '[]'::jsonb,
  channel_prices jsonb not null default '{}'::jsonb,
  recipe jsonb not null default '[]'::jsonb,
  supplier_id text,
  supplier_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Pelanggan & Supplier
create table if not exists public.customers (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  tax_id text,
  tier text not null default 'retail' check (tier in ('retail', 'member', 'wholesale')),
  notes text,
  receivable_balance numeric(16,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Simulasi / Penawaran & Transaksi
create table if not exists public.quotations (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  doc_number text not null,
  title text,
  customer_id text,
  customer_name text,
  customer_phone text,
  channel text,
  lines jsonb not null,
  charges jsonb not null default '[]'::jsonb,
  settings jsonb not null,
  summary jsonb not null,
  notes text,
  status text not null default 'draft' check (status in ('draft', 'converted')),
  converted_transaction_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  doc_number text not null,
  doc_type text not null check (doc_type in ('sale', 'order', 'invoice')),
  channel text,
  customer_id text,
  customer_name text,
  customer_phone text,
  customer_tax_id text,
  table_or_ref text,
  order_status text,
  estimated_finish text,
  due_date text,
  lines jsonb not null,
  charges jsonb not null default '[]'::jsonb,
  settings jsonb not null,
  summary jsonb not null,
  payments jsonb not null default '[]'::jsonb,
  paid_total numeric(16,2) not null default 0,
  balance_due numeric(16,2) not null default 0,
  payment_status text not null check (payment_status in ('unpaid', 'partial', 'paid')),
  notes text,
  shift_id text,
  cashier_name text,
  voided boolean not null default false,
  void_reason text,
  voided_by text,
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. Mutasi Stok, Pengeluaran & Shift Kasir
create table if not exists public.inventory_movements (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null,
  item_name text not null,
  type text not null check (type in ('restock', 'opname', 'waste', 'sale', 'void_return')),
  qty_delta numeric(16,4) not null,
  unit text,
  unit_cost numeric(16,2),
  total_cost numeric(16,2),
  new_avg_hpp numeric(16,2),
  new_stock numeric(16,4) not null,
  supplier_id text,
  supplier_name text,
  reference_doc text,
  notes text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  category text not null,
  amount numeric(16,2) not null,
  date text not null,
  payment_method text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id text primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  cashier_name text not null,
  opening_cash numeric(16,2) not null default 0,
  cash_sales numeric(16,2) default 0,
  cash_in numeric(16,2) default 0,
  cash_out numeric(16,2) default 0,
  rounding_diff numeric(16,2) default 0,
  expected_cash numeric(16,2) default 0,
  actual_cash numeric(16,2),
  difference numeric(16,2),
  cash_logs jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helper Fungsi Role RLS untuk Supabase Auth
create or replace function public.has_business_role(target_business_id text, allowed_roles text[])
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.businesses b
    where b.id = target_business_id and b.owner_id = auth.uid()
  ) or exists (
    select 1 from public.business_members m
    where m.business_id = target_business_id
      and m.auth_uid = auth.uid()
      and m.active = true
      and m.role = any(allowed_roles)
  );
$$;

-- Aktifkan Row Level Security di seluruh tabel
alter table public.user_profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.catalog_items enable row level security;
alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.quotations enable row level security;
alter table public.transactions enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.expenses enable row level security;
alter table public.shifts enable row level security;

-- Contoh Kebijakan RLS Dasar per Role
create policy "owner_manage_businesses" on public.businesses
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "members_read_business" on public.businesses
  for select using (public.has_business_role(id, array['owner','admin','cashier','staff']));

create policy "owner_manage_members" on public.business_members
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "self_read_membership" on public.business_members
  for select using (auth_uid = auth.uid());

create policy "role_read_items" on public.catalog_items
  for select using (public.has_business_role(business_id, array['owner','admin','cashier','staff']));

create policy "admin_write_items" on public.catalog_items
  for all using (public.has_business_role(business_id, array['owner','admin']))
  with check (public.has_business_role(business_id, array['owner','admin']));

create policy "cashier_create_read_transactions" on public.transactions
  for select using (public.has_business_role(business_id, array['owner','admin','cashier','staff']));

create policy "cashier_insert_transactions" on public.transactions
  for insert with check (public.has_business_role(business_id, array['owner','admin','cashier']));

create policy "owner_delete_transactions" on public.transactions
  for delete using (exists (select 1 from public.businesses b where b.id = business_id and b.owner_id = auth.uid()));
