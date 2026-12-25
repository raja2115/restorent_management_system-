-- RestroFlow core schema: tables, constraints, indexes, RLS
begin;

create extension if not exists pgcrypto with schema extensions;

create type public.staff_role as enum ('super_admin', 'kitchen', 'cashier', 'waiter');
create type public.order_status as enum ('new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled');
create type public.payment_state as enum ('unpaid', 'paid');
create type public.payment_method as enum ('cash', 'upi', 'card', 'online');

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  gstin text,
  address text,
  phone text,
  gst_rate numeric(5,2) not null default 5 check (gst_rate between 0 and 28),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  full_name text,
  email text,
  role public.staff_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index profiles_restaurant_idx on public.profiles(restaurant_id);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 500),
  price numeric(10,2) not null check (price >= 0 and price <= 100000),
  image_url text,
  is_veg boolean not null default true,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);
create index menu_items_restaurant_idx on public.menu_items(restaurant_id, category_id);

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 30),
  seats int not null default 4 check (seats between 1 and 30),
  qr_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  pos_x int not null default 0 check (pos_x between 0 and 11),
  pos_y int not null default 0 check (pos_y between 0 and 11),
  status text not null default 'free' check (status in ('free', 'occupied')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, label)
);

create table public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.dining_tables(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index table_sessions_one_open on public.table_sessions(table_id) where status = 'open';

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid references public.dining_tables(id) on delete set null,
  session_id uuid references public.table_sessions(id) on delete set null,
  order_code text not null unique,
  customer_token text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  customer_name text check (char_length(customer_name) <= 80),
  notes text check (char_length(notes) <= 300),
  status public.order_status not null default 'new',
  payment_status public.payment_state not null default 'unpaid',
  subtotal numeric(10,2) not null check (subtotal >= 0),
  discount numeric(10,2) not null default 0 check (discount >= 0),
  gst_rate numeric(5,2) not null,
  tax numeric(10,2) not null check (tax >= 0),
  total numeric(10,2) not null check (total >= 0),
  idempotency_key text not null unique,
  collected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount <= subtotal)
);
create index orders_restaurant_status_idx on public.orders(restaurant_id, status, created_at desc);
create index orders_session_idx on public.orders(session_id);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity int not null check (quantity between 1 and 50),
  line_total numeric(10,2) not null check (line_total >= 0),
  instructions text check (char_length(instructions) <= 200)
);
create index order_items_order_idx on public.order_items(order_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  method public.payment_method not null,
  amount numeric(10,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  reference text check (char_length(reference) <= 120),
  provider_order_id text unique,
  provider_payment_id text unique,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index payments_one_verified_per_order on public.payments(order_id) where status = 'verified';
create index payments_restaurant_idx on public.payments(restaurant_id, created_at desc);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  unit text not null default 'kg' check (char_length(unit) between 1 and 15),
  quantity numeric(12,3) not null default 0 check (quantity >= 0),
  low_stock_threshold numeric(12,3) not null default 0 check (low_stock_threshold >= 0),
  cost_per_unit numeric(10,2) not null default 0 check (cost_per_unit >= 0),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  quantity numeric(12,3) not null check (quantity > 0),
  unique (menu_item_id, inventory_item_id)
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  phone text,
  email text,
  address text,
  created_at timestamptz not null default now()
);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  quantity numeric(12,3) not null check (quantity > 0),
  total_cost numeric(10,2) not null check (total_cost >= 0),
  purchased_on date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category text not null check (char_length(category) between 1 and 60),
  amount numeric(10,2) not null check (amount > 0),
  description text,
  spent_on date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  audience public.staff_role[] not null,
  title text not null,
  body text,
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_restaurant_idx on public.notifications(restaurant_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  actor_id uuid,
  action text not null,
  table_name text not null,
  record_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_restaurant_idx on public.audit_logs(restaurant_id, created_at desc);

-- Identity helpers (security definer so policies can read profiles without recursion)
create function public.my_restaurant() returns uuid
language sql stable security definer set search_path = '' as $$
  select restaurant_id from public.profiles where id = auth.uid() and is_active
$$;

create function public.has_role(roles public.staff_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active and role = any(roles))
$$;

create function public.my_role() returns public.staff_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

-- RLS
alter table public.restaurants enable row level security;
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.dining_tables enable row level security;
alter table public.table_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.inventory_items enable row level security;
alter table public.recipes enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;
alter table public.expenses enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, update on public.restaurants to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update (is_read) on public.notifications to authenticated;
grant select on public.table_sessions, public.orders, public.order_items, public.payments, public.audit_logs to authenticated;
grant select, insert, update, delete on public.categories, public.menu_items, public.dining_tables,
  public.inventory_items, public.recipes, public.suppliers, public.purchases, public.expenses to authenticated;
grant all on all tables in schema public to service_role;

create policy restaurants_select on public.restaurants for select to authenticated using (id = public.my_restaurant());
create policy restaurants_update on public.restaurants for update to authenticated
  using (id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[]))
  with check (id = public.my_restaurant());

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[])));
create policy profiles_update on public.profiles for update to authenticated
  using (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[]) and id <> auth.uid())
  with check (restaurant_id = public.my_restaurant());

-- Staff read, admin write for catalog / back-office tables
do $$
declare t text;
begin
  foreach t in array array['categories','menu_items','dining_tables','inventory_items','recipes','suppliers','purchases','expenses'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (restaurant_id = public.my_restaurant())', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (restaurant_id = public.my_restaurant() and public.has_role(array[''super_admin'']::public.staff_role[]))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (restaurant_id = public.my_restaurant() and public.has_role(array[''super_admin'']::public.staff_role[])) with check (restaurant_id = public.my_restaurant())', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (restaurant_id = public.my_restaurant() and public.has_role(array[''super_admin'']::public.staff_role[]))', t);
  end loop;
end $$;

create policy table_sessions_select on public.table_sessions for select to authenticated using (restaurant_id = public.my_restaurant());
create policy orders_select on public.orders for select to authenticated using (restaurant_id = public.my_restaurant());
create policy order_items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.restaurant_id = public.my_restaurant()));
create policy payments_select on public.payments for select to authenticated
  using (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin','cashier']::public.staff_role[]));
create policy notifications_select on public.notifications for select to authenticated
  using (restaurant_id = public.my_restaurant() and public.my_role() = any(audience));
create policy notifications_update on public.notifications for update to authenticated
  using (restaurant_id = public.my_restaurant() and public.my_role() = any(audience))
  with check (restaurant_id = public.my_restaurant());
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[]));

commit;
