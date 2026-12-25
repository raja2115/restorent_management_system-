-- RestroFlow 006: Customer profiles, lifetime loyalty milestones (every 10 paid & collected orders),
-- two-stage single-use vouchers, cashier cash tendered/change, and secure waiter handover PIN.
-- Does NOT modify migrations 001-005. Do NOT re-run 001-005.
begin;

-- 1. Customer profiles (separate from staff public.profiles)
create table if not exists public.customer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid references public.restaurants(id) on delete set null,
  phone text unique,
  full_name text check (char_length(full_name) <= 80),
  lifetime_completed_orders int not null default 0 check (lifetime_completed_orders >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_profiles_restaurant_idx on public.customer_profiles(restaurant_id);

-- 2. Loyalty milestones (every 10 paid & collected orders)
create table if not exists public.loyalty_milestones (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  milestone_number int not null check (milestone_number > 0 and milestone_number % 10 = 0),
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected', 'voucher_issued')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 300),
  created_at timestamptz not null default now(),
  unique (restaurant_id, customer_id, milestone_number)
);
create index if not exists loyalty_milestones_restaurant_idx on public.loyalty_milestones(restaurant_id, status, created_at desc);

-- 3. Two-stage single-use vouchers (draft -> active -> redeemed | revoked | expired)
create table if not exists public.loyalty_vouchers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  milestone_id uuid unique references public.loyalty_milestones(id) on delete set null,
  code text not null unique,
  discount_amount numeric(10,2) not null check (discount_amount > 0),
  min_order_amount numeric(10,2) not null default 0 check (min_order_amount >= 0),
  status text not null default 'draft' check (status in ('draft', 'active', 'redeemed', 'revoked', 'expired')),
  created_by uuid references auth.users(id) on delete set null,
  activated_by uuid references auth.users(id) on delete set null,
  activated_at timestamptz,
  redeemed_order_id uuid unique references public.orders(id) on delete set null,
  redeemed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists loyalty_vouchers_customer_idx on public.loyalty_vouchers(customer_id, status);
create index if not exists loyalty_vouchers_restaurant_idx on public.loyalty_vouchers(restaurant_id, status, created_at desc);

-- 4. Secure handover PIN table (no direct SELECT for staff so waiters cannot peek)
create table if not exists public.order_handover_pins (
  order_id uuid primary key references public.orders(id) on delete cascade,
  pin_code text not null check (pin_code ~ '^[0-9]{4}$'),
  attempts int not null default 0 check (attempts >= 0),
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 5. Additive columns on orders & payments (preserves existing data & GST)
alter table public.orders
  add column if not exists customer_id uuid references auth.users(id) on delete set null,
  add column if not exists customer_phone text check (char_length(customer_phone) <= 24),
  add column if not exists voucher_id uuid references public.loyalty_vouchers(id) on delete set null,
  add column if not exists voucher_discount numeric(10,2) not null default 0 check (voucher_discount >= 0);

alter table public.payments
  add column if not exists amount_tendered numeric(10,2) check (amount_tendered is null or amount_tendered >= 0),
  add column if not exists change_given numeric(10,2) check (change_given is null or change_given >= 0);

-- 6. RLS & Grants
alter table public.customer_profiles enable row level security;
alter table public.loyalty_milestones enable row level security;
alter table public.loyalty_vouchers enable row level security;
alter table public.order_handover_pins enable row level security;

revoke all on public.customer_profiles, public.loyalty_milestones, public.loyalty_vouchers, public.order_handover_pins from anon, authenticated;
grant select, update (full_name) on public.customer_profiles to authenticated;
grant select on public.loyalty_milestones, public.loyalty_vouchers to authenticated;
grant all on public.customer_profiles, public.loyalty_milestones, public.loyalty_vouchers, public.order_handover_pins to service_role;

drop policy if exists customer_profiles_select on public.customer_profiles;
create policy customer_profiles_select on public.customer_profiles for select to authenticated
  using (id = auth.uid() or (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[])));

drop policy if exists customer_profiles_update on public.customer_profiles;
create policy customer_profiles_update on public.customer_profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists loyalty_milestones_select on public.loyalty_milestones;
create policy loyalty_milestones_select on public.loyalty_milestones for select to authenticated
  using (customer_id = auth.uid() or (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[])));

drop policy if exists loyalty_vouchers_select on public.loyalty_vouchers;
create policy loyalty_vouchers_select on public.loyalty_vouchers for select to authenticated
  using (
    (customer_id = auth.uid() and status in ('active', 'redeemed', 'expired'))
    or (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin','cashier']::public.staff_role[]))
  );

-- Audit triggers on loyalty tables
drop trigger if exists loyalty_milestones_audit on public.loyalty_milestones;
create trigger loyalty_milestones_audit after insert or update or delete on public.loyalty_milestones
  for each row execute function public.audit_row();

drop trigger if exists loyalty_vouchers_audit on public.loyalty_vouchers;
create trigger loyalty_vouchers_audit after insert or update or delete on public.loyalty_vouchers
  for each row execute function public.audit_row();

-- 7. Helper: customer profile upsert
create or replace function public.upsert_customer_profile(p_full_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_row public.customer_profiles;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select phone into v_phone from auth.users where id = v_uid;
  insert into public.customer_profiles (id, phone, full_name, updated_at)
  values (v_uid, v_phone, nullif(left(trim(p_full_name), 80), ''), now())
  on conflict (id) do update set
    phone = coalesce(excluded.phone, public.customer_profiles.phone),
    full_name = coalesce(nullif(left(trim(p_full_name), 80), ''), public.customer_profiles.full_name),
    updated_at = now()
  returning * into v_row;
  return jsonb_build_object(
    'id', v_row.id,
    'phone', v_row.phone,
    'full_name', v_row.full_name,
    'lifetime_completed_orders', v_row.lifetime_completed_orders
  );
end $$;

-- 8. Customer dashboard (profile + cross-table order history + milestones + vouchers)
create or replace function public.get_my_customer_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.customer_profiles;
begin
  if v_uid is null then return null; end if;
  select * into v_prof from public.customer_profiles where id = v_uid;

  return jsonb_build_object(
    'profile', case when v_prof.id is not null then jsonb_build_object(
      'id', v_prof.id,
      'phone', v_prof.phone,
      'full_name', v_prof.full_name,
      'lifetime_completed_orders', v_prof.lifetime_completed_orders
    ) else null end,
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'order_code', o.order_code,
        'customer_token', o.customer_token,
        'table_label', t.label,
        'restaurant_name', r.name,
        'status', o.status,
        'payment_status', o.payment_status,
        'total', o.total,
        'voucher_discount', o.voucher_discount,
        'created_at', o.created_at
      ) order by o.created_at desc)
      from public.orders o
      left join public.dining_tables t on t.id = o.table_id
      left join public.restaurants r on r.id = o.restaurant_id
      where o.customer_id = v_uid
    ), '[]'::jsonb),
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'milestone_number', m.milestone_number,
        'status', m.status,
        'created_at', m.created_at
      ) order by m.milestone_number desc)
      from public.loyalty_milestones m
      where m.customer_id = v_uid
    ), '[]'::jsonb),
    'vouchers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'code', v.code,
        'discount_amount', v.discount_amount,
        'min_order_amount', v.min_order_amount,
        'status', v.status,
        'expires_at', v.expires_at,
        'redeemed_at', v.redeemed_at
      ) order by v.created_at desc)
      from public.loyalty_vouchers v
      where v.customer_id = v_uid and v.status in ('active', 'redeemed', 'expired')
    ), '[]'::jsonb)
  );
end $$;

-- 9. Update place_order to attach authenticated customer_id/phone & generate 4-digit handover PIN
-- Preserves exact 5-arg signature, FOR UPDATE lock, one-active-order rule & constraint diagnostics from 003.
create or replace function public.place_order(p_token text, p_items jsonb, p_idempotency_key text,
  p_customer_name text default null, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_table public.dining_tables;
  v_existing public.orders;
  v_session uuid;
  v_gst numeric;
  v_subtotal numeric := 0;
  v_order public.orders;
  v_code text;
  v_count int;
  v_constraint text;
  v_attempts int := 0;
  v_uid uuid := auth.uid();
  v_phone text;
  v_pin text;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 16 and 100 then
    raise exception 'Invalid request key';
  end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
  end if;

  select * into v_table from public.dining_tables where qr_token = p_token and is_active for update;
  if not found then raise exception 'Invalid table QR code'; end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
  end if;

  if v_table.status = 'occupied' or exists (
    select 1 from public.orders o
    where o.table_id = v_table.id
      and not (o.status = 'cancelled' or (o.status = 'completed' and o.payment_status = 'paid'))
  ) then
    raise exception 'This table currently has an active order. Please wait until payment and serving are completed.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Cart must contain between 1 and 30 lines';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where jsonb_typeof(e -> 'quantity') <> 'number'
                or (e ->> 'quantity')::numeric <> trunc((e ->> 'quantity')::numeric)
                or (e ->> 'quantity')::numeric < 1) then
    raise exception 'Quantities must be positive whole numbers';
  end if;

  select count(*) into v_count from public.orders where table_id = v_table.id and created_at > now() - interval '5 minutes';
  if v_count >= 8 then raise exception 'Too many orders from this table. Please wait a moment.'; end if;

  select gst_rate into v_gst from public.restaurants where id = v_table.restaurant_id;

  if v_uid is not null then
    select phone into v_phone from auth.users where id = v_uid;
    -- Only link customer_id if the caller is NOT a staff profile
    if exists (select 1 from public.profiles where id = v_uid) then
      v_uid := null;
      v_phone := null;
    else
      insert into public.customer_profiles (id, restaurant_id, phone, full_name, updated_at)
      values (v_uid, v_table.restaurant_id, v_phone, nullif(left(trim(p_customer_name), 80), ''), now())
      on conflict (id) do update set
        restaurant_id = coalesce(public.customer_profiles.restaurant_id, excluded.restaurant_id),
        phone = coalesce(excluded.phone, public.customer_profiles.phone),
        updated_at = now();
    end if;
  end if;

  create temp table _lines on commit drop as
    select m.id as menu_item_id, m.name, m.price, sum((e ->> 'quantity')::int)::int as quantity,
           left(string_agg(nullif(trim(e ->> 'instructions'), ''), '; '), 200) as instructions
    from jsonb_array_elements(p_items) e
    join public.menu_items m on m.id = (e ->> 'menu_item_id')::uuid
      and m.restaurant_id = v_table.restaurant_id and m.is_available
    group by m.id, m.name, m.price;

  if (select count(*) from _lines) <> (select count(distinct e ->> 'menu_item_id') from jsonb_array_elements(p_items) e) then
    raise exception 'Some items are no longer available';
  end if;
  if exists (select 1 from _lines where quantity > 50) or (select sum(quantity) from _lines) > 200 then
    raise exception 'Quantity limit exceeded';
  end if;

  select coalesce(sum(price * quantity), 0) into v_subtotal from _lines;

  loop
    v_attempts := v_attempts + 1;
    begin
      select id into v_session from public.table_sessions where table_id = v_table.id and status = 'open';
      if v_session is null then
        insert into public.table_sessions (restaurant_id, table_id) values (v_table.restaurant_id, v_table.id) returning id into v_session;
      end if;
      update public.dining_tables set status = 'occupied' where id = v_table.id;

      loop
        v_code := 'RF' || upper(encode(extensions.gen_random_bytes(3), 'hex'));
        exit when not exists (select 1 from public.orders where order_code = v_code);
      end loop;

      insert into public.orders (restaurant_id, table_id, session_id, order_code, customer_id, customer_phone,
        customer_name, notes, subtotal, gst_rate, tax, total, idempotency_key)
      values (v_table.restaurant_id, v_table.id, v_session, v_code, v_uid, v_phone,
        nullif(left(trim(p_customer_name), 80), ''), nullif(left(trim(p_notes), 300), ''),
        v_subtotal, v_gst, round(v_subtotal * v_gst / 100, 2),
        v_subtotal + round(v_subtotal * v_gst / 100, 2), p_idempotency_key)
      returning * into v_order;

      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'orders_idempotency_key_key' then
        select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
        if found then
          return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
        end if;
        raise;
      elsif v_constraint = 'orders_order_code_key' then
        if v_attempts >= 10 then
          raise exception 'Could not allocate a unique order code. Please try again.';
        end if;
        continue;
      elsif v_constraint in ('orders_one_active_per_table', 'table_sessions_one_open') then
        raise exception 'This table currently has an active order. Please wait until payment and serving are completed.';
      else
        raise;
      end if;
    end;
  end loop;

  insert into public.order_items (order_id, menu_item_id, name, unit_price, quantity, line_total, instructions)
  select v_order.id, menu_item_id, name, price, quantity, price * quantity, instructions from _lines;

  -- Generate 4-digit handover PIN (stored outside orders table so waiters cannot read it)
  v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int) % 10000)::text, 4, '0');
  insert into public.order_handover_pins (order_id, pin_code) values (v_order.id, v_pin);

  insert into public.notifications (restaurant_id, audience, title, body, link)
  values (v_table.restaurant_id, array['kitchen','super_admin','waiter']::public.staff_role[],
    'New order ' || v_code, 'Table ' || v_table.label || ' - total ' || v_order.total, '/kitchen');

  return jsonb_build_object('order_code', v_order.order_code, 'customer_token', v_order.customer_token);
end $$;

-- 10. Update get_customer_order to return handover_pin, voucher info & cash tendered/change
create or replace function public.get_customer_order(p_code text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_pin public.order_handover_pins;
  v_voucher public.loyalty_vouchers;
begin
  select * into v_order from public.orders
  where order_code = p_code
    and (customer_token = p_token or (auth.uid() is not null and customer_id = auth.uid()));
  if not found then return null; end if;

  select * into v_pin from public.order_handover_pins where order_id = v_order.id;
  if v_order.voucher_id is not null then
    select * into v_voucher from public.loyalty_vouchers where id = v_order.voucher_id;
  end if;

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id, 'order_code', v_order.order_code, 'status', v_order.status,
      'payment_status', v_order.payment_status, 'subtotal', v_order.subtotal, 'discount', v_order.discount,
      'voucher_discount', v_order.voucher_discount, 'voucher_code', v_voucher.code,
      'gst_rate', v_order.gst_rate, 'tax', v_order.tax, 'total', v_order.total,
      'customer_name', v_order.customer_name, 'notes', v_order.notes,
      'created_at', v_order.created_at, 'collected_at', v_order.collected_at,
      'handover_pin', case when v_order.status not in ('completed', 'cancelled') then v_pin.pin_code else null end,
      'pin_verified', v_pin.verified_at is not null
    ),
    'table', (select jsonb_build_object('label', t.label) from public.dining_tables t where t.id = v_order.table_id),
    'restaurant', (select jsonb_build_object('name', r.name, 'gstin', r.gstin, 'address', r.address, 'phone', r.phone)
                   from public.restaurants r where r.id = v_order.restaurant_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity, 'unit_price', i.unit_price,
                 'line_total', i.line_total, 'instructions', i.instructions)) from public.order_items i where i.order_id = v_order.id), '[]'::jsonb),
    'payment', (select jsonb_build_object('method', p.method, 'amount', p.amount, 'amount_tendered', p.amount_tendered,
                 'change_given', p.change_given, 'verified_at', p.verified_at, 'reference', p.reference)
                from public.payments p where p.order_id = v_order.id and p.status = 'verified')
  );
end $$;

-- 11. Atomic single-use voucher redemption (internal helper + customer/cashier RPCs)
create or replace function public._redeem_voucher_on_order(p_order public.orders, p_voucher_code text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_voucher public.loyalty_vouchers;
  v_code text := upper(trim(coalesce(p_voucher_code, '')));
  v_applied numeric;
  v_taxable numeric;
  v_tax numeric;
begin
  if v_code = '' then raise exception 'Voucher code is required'; end if;
  if p_order.payment_status = 'paid' or p_order.status = 'cancelled' then
    raise exception 'Order is already settled';
  end if;
  if p_order.voucher_id is not null then
    raise exception 'A voucher has already been applied to this order';
  end if;

  select * into v_voucher from public.loyalty_vouchers
  where code = v_code and restaurant_id = p_order.restaurant_id for update;
  if not found then raise exception 'Voucher not found'; end if;
  if v_voucher.status <> 'active' then raise exception 'Voucher is not active (status: %)', v_voucher.status; end if;
  if v_voucher.expires_at is not null and v_voucher.expires_at < now() then
    update public.loyalty_vouchers set status = 'expired' where id = v_voucher.id;
    raise exception 'Voucher has expired';
  end if;
  if p_order.subtotal < v_voucher.min_order_amount then
    raise exception 'Minimum order amount of % required for this voucher', v_voucher.min_order_amount;
  end if;
  if p_order.customer_id is not null and v_voucher.customer_id <> p_order.customer_id then
    raise exception 'This voucher belongs to another customer';
  end if;

  v_applied := least(v_voucher.discount_amount, greatest(0, p_order.subtotal - p_order.discount));
  v_taxable := greatest(0, p_order.subtotal - p_order.discount - v_applied);
  v_tax := round(v_taxable * p_order.gst_rate / 100, 2);

  update public.loyalty_vouchers
  set status = 'redeemed', redeemed_order_id = p_order.id, redeemed_at = now()
  where id = v_voucher.id;

  update public.orders
  set voucher_id = v_voucher.id, voucher_discount = v_applied, tax = v_tax,
      total = v_taxable + v_tax, updated_at = now()
  where id = p_order.id;

  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (p_order.restaurant_id, auth.uid(), 'VOUCHER_REDEEMED', 'orders', p_order.id::text,
    jsonb_build_object('voucher_code', v_voucher.code, 'voucher_discount', v_applied));

  return v_applied;
end $$;

create or replace function public.apply_voucher_to_order(p_order_code text, p_customer_token text, p_voucher_code text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders
  where order_code = upper(trim(p_order_code))
    and (customer_token = p_customer_token or (auth.uid() is not null and customer_id = auth.uid()))
  for update;
  if not found then raise exception 'Order not found'; end if;
  -- Customer-initiated voucher redemption requires ownership match when voucher exists
  if not exists (
    select 1 from public.loyalty_vouchers v
    where v.code = upper(trim(coalesce(p_voucher_code, '')))
      and v.customer_id = auth.uid()
      and v.restaurant_id = v_order.restaurant_id
  ) then
    raise exception 'Sign in with the voucher owner phone number to redeem this voucher';
  end if;
  return public._redeem_voucher_on_order(v_order, p_voucher_code);
end $$;

create or replace function public.cashier_apply_voucher(p_order uuid, p_voucher_code text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['cashier','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  return public._redeem_voucher_on_order(v_order, p_voucher_code);
end $$;

-- 12. Cashier payment recording with optional cash tendered & change calculation (backwards compatible)
drop function if exists public.cashier_record_payment(uuid, public.payment_method, numeric, text);
create or replace function public.cashier_record_payment(
  p_order uuid,
  p_method public.payment_method,
  p_amount numeric,
  p_reference text default null,
  p_amount_tendered numeric default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_tendered numeric;
  v_change numeric := 0;
begin
  if not public.has_role(array['cashier','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  if p_method = 'online' then raise exception 'Online payments are verified by the payment gateway'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = 'cancelled' then raise exception 'Order is cancelled'; end if;
  if v_order.payment_status = 'paid' then raise exception 'Order is already paid'; end if;
  if p_amount is null or round(p_amount, 2) <> v_order.total then raise exception 'Amount must equal the bill total %', v_order.total; end if;
  if p_method in ('upi','card') and coalesce(trim(p_reference), '') = '' then raise exception 'Transaction reference is required'; end if;

  if p_method = 'cash' then
    v_tendered := coalesce(round(p_amount_tendered, 2), v_order.total);
    if v_tendered < v_order.total then
      raise exception 'Cash tendered (%) is less than bill total (%)', v_tendered, v_order.total;
    end if;
    v_change := round(v_tendered - v_order.total, 2);
  end if;

  insert into public.payments (restaurant_id, order_id, method, amount, amount_tendered, change_given,
    status, reference, verified_by, verified_at)
  values (v_order.restaurant_id, p_order, p_method, v_order.total, v_tendered, v_change,
    'verified', nullif(left(trim(p_reference), 120), ''), auth.uid(), now());
  update public.orders set payment_status = 'paid', updated_at = now() where id = p_order;
  perform public.close_session_if_done(v_order.session_id);

  return jsonb_build_object('amount', v_order.total, 'amount_tendered', v_tendered, 'change_given', v_change);
end $$;

-- 13. Confirm collection with secure waiter handover PIN + loyalty milestone trigger (every 10 orders)
drop function if exists public.confirm_collection(uuid);
create or replace function public.confirm_collection(p_order uuid, p_pin text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_pin public.order_handover_pins;
  v_role public.staff_role := public.my_role();
  v_total_completed int;
begin
  if not public.has_role(array['cashier','waiter','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('ready', 'dispatched') then raise exception 'Order is not ready yet'; end if;
  if v_order.payment_status <> 'paid' then raise exception 'Payment must be verified before collection'; end if;

  select * into v_pin from public.order_handover_pins where order_id = p_order for update;
  if found and v_pin.verified_at is null and v_role = 'waiter' then
    if v_pin.attempts >= 5 then
      raise exception 'PIN locked after 5 failed attempts. Ask Cashier or Admin to confirm handover.';
    end if;
    if coalesce(trim(p_pin), '') = '' then
      raise exception 'Customer 4-digit handover PIN is required';
    end if;
    if trim(p_pin) <> v_pin.pin_code then
      update public.order_handover_pins set attempts = attempts + 1 where order_id = p_order;
      raise exception 'Invalid handover PIN';
    end if;
    update public.order_handover_pins set verified_at = now(), verified_by = auth.uid() where order_id = p_order;
  elsif found and v_pin.verified_at is null then
    update public.order_handover_pins set verified_at = now(), verified_by = auth.uid() where order_id = p_order;
  end if;

  update public.orders set status = 'completed', collected_at = now(), updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'COLLECTED', 'orders', p_order::text,
    jsonb_build_object('pin_verified', v_pin.order_id is not null, 'role', v_role));

  -- Increment lifetime completed orders & create milestone every 10 orders
  if v_order.customer_id is not null then
    insert into public.customer_profiles (id, restaurant_id, phone, lifetime_completed_orders, updated_at)
    values (v_order.customer_id, v_order.restaurant_id, v_order.customer_phone, 1, now())
    on conflict (id) do update set
      lifetime_completed_orders = public.customer_profiles.lifetime_completed_orders + 1,
      updated_at = now()
    returning lifetime_completed_orders into v_total_completed;

    if v_total_completed > 0 and (v_total_completed % 10) = 0 then
      insert into public.loyalty_milestones (restaurant_id, customer_id, milestone_number, status)
      values (v_order.restaurant_id, v_order.customer_id, v_total_completed, 'pending_review')
      on conflict (restaurant_id, customer_id, milestone_number) do nothing;

      insert into public.notifications (restaurant_id, audience, title, body, link)
      values (v_order.restaurant_id, array['super_admin']::public.staff_role[],
        'Loyalty milestone reached', 'Customer reached ' || v_total_completed || ' completed orders', '/admin/loyalty');
    end if;
  end if;

  perform public.close_session_if_done(v_order.session_id);
end $$;

-- 14. Admin loyalty milestone review & two-stage voucher generation/activation
create or replace function public.admin_review_milestone(p_milestone uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m public.loyalty_milestones;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  select * into v_m from public.loyalty_milestones
  where id = p_milestone and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Milestone not found'; end if;
  if v_m.status <> 'pending_review' then raise exception 'Milestone is already reviewed'; end if;
  update public.loyalty_milestones
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(left(trim(p_note), 300), '')
  where id = p_milestone;
end $$;

create or replace function public.admin_create_voucher_draft(
  p_milestone uuid,
  p_discount_amount numeric,
  p_min_order_amount numeric default 0,
  p_expires_days int default 30
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.loyalty_milestones;
  v_code text;
  v_voucher public.loyalty_vouchers;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  if p_discount_amount is null or p_discount_amount <= 0 then raise exception 'Discount must be positive'; end if;
  if p_min_order_amount is null or p_min_order_amount < 0 then raise exception 'Invalid minimum order amount'; end if;

  select * into v_m from public.loyalty_milestones
  where id = p_milestone and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Milestone not found'; end if;
  if v_m.status <> 'approved' then raise exception 'Milestone must be approved before issuing a voucher'; end if;

  loop
    v_code := 'RFV' || upper(encode(extensions.gen_random_bytes(4), 'hex'));
    exit when not exists (select 1 from public.loyalty_vouchers where code = v_code);
  end loop;

  insert into public.loyalty_vouchers (restaurant_id, customer_id, milestone_id, code,
    discount_amount, min_order_amount, status, created_by, expires_at)
  values (v_m.restaurant_id, v_m.customer_id, v_m.id, v_code,
    round(p_discount_amount, 2), round(p_min_order_amount, 2), 'draft', auth.uid(),
    case when p_expires_days > 0 then now() + make_interval(days => p_expires_days) else null end)
  returning * into v_voucher;

  update public.loyalty_milestones set status = 'voucher_issued' where id = v_m.id;

  return jsonb_build_object('id', v_voucher.id, 'code', v_voucher.code, 'status', v_voucher.status);
end $$;

create or replace function public.admin_activate_voucher(p_voucher uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_v public.loyalty_vouchers;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_v from public.loyalty_vouchers
  where id = p_voucher and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Voucher not found'; end if;
  if v_v.status <> 'draft' then raise exception 'Only draft vouchers can be activated'; end if;
  update public.loyalty_vouchers set status = 'active', activated_by = auth.uid(), activated_at = now() where id = p_voucher;
end $$;

create or replace function public.admin_revoke_voucher(p_voucher uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_v public.loyalty_vouchers;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_v from public.loyalty_vouchers
  where id = p_voucher and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Voucher not found'; end if;
  if v_v.status not in ('draft', 'active') then raise exception 'Redeemed or expired vouchers cannot be revoked'; end if;
  update public.loyalty_vouchers set status = 'revoked' where id = p_voucher;
end $$;

-- 15. Function execute grants
revoke execute on function public.upsert_customer_profile(text), public.get_my_customer_dashboard(),
  public._redeem_voucher_on_order(public.orders, text), public.apply_voucher_to_order(text, text, text),
  public.cashier_apply_voucher(uuid, text), public.cashier_record_payment(uuid, public.payment_method, numeric, text, numeric),
  public.confirm_collection(uuid, text), public.admin_review_milestone(uuid, text, text),
  public.admin_create_voucher_draft(uuid, numeric, numeric, int), public.admin_activate_voucher(uuid),
  public.admin_revoke_voucher(uuid) from public, anon, authenticated;

grant execute on function public.upsert_customer_profile(text), public.get_my_customer_dashboard(),
  public.apply_voucher_to_order(text, text, text) to authenticated;

grant execute on function public.cashier_apply_voucher(uuid, text),
  public.cashier_record_payment(uuid, public.payment_method, numeric, text, numeric),
  public.confirm_collection(uuid, text),
  public.admin_review_milestone(uuid, text, text),
  public.admin_create_voucher_draft(uuid, numeric, numeric, int),
  public.admin_activate_voucher(uuid),
  public.admin_revoke_voucher(uuid) to authenticated;

grant execute on function public.place_order(text, jsonb, text, text, text),
  public.get_customer_order(text, text) to anon, authenticated;

commit;
