-- RestroFlow 008: Phone-grouped guest loyalty without OTP dependency.
-- Preserves all existing tables, records, GST, PIN lockout (007), and migrations 001-007.
-- Does NOT delete any existing customer_profiles, milestones, or vouchers.
begin;

-- 1. Phone normalization helper (consistent across JS and Postgres)
create or replace function public.normalize_phone(p_phone text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_digits text;
begin
  if p_phone is null then return null; end if;
  v_digits := regexp_replace(trim(p_phone), '[^0-9]', '', 'g');
  if char_length(v_digits) = 10 then
    return '+91' || v_digits;
  elsif char_length(v_digits) = 11 and left(v_digits, 1) = '0' then
    return '+91' || substr(v_digits, 2);
  elsif char_length(v_digits) = 12 and left(v_digits, 2) = '91' then
    return '+' || v_digits;
  elsif char_length(v_digits) between 10 and 15 then
    return '+' || v_digits;
  end if;
  return null;
end $$;

-- 2. Phone-grouped loyalty accounts (no auth.users / OTP required)
create table if not exists public.customer_loyalty_accounts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  phone_normalized text not null,
  display_name text check (char_length(display_name) <= 80),
  lifetime_completed_orders int not null default 0 check (lifetime_completed_orders >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, phone_normalized)
);
create index if not exists customer_loyalty_accounts_rest_idx
  on public.customer_loyalty_accounts(restaurant_id, lifetime_completed_orders desc);

-- 3. Additive columns on orders (prevent double-counting loyalty)
alter table public.orders
  add column if not exists customer_phone_normalized text check (char_length(customer_phone_normalized) <= 24),
  add column if not exists loyalty_counted_at timestamptz;
create index if not exists orders_phone_norm_idx on public.orders(restaurant_id, customer_phone_normalized);

-- 4. Allow milestones & vouchers to reference phone-grouped loyalty accounts (without deleting legacy customer_id rows)
alter table public.loyalty_milestones
  alter column customer_id drop not null,
  add column if not exists loyalty_account_id uuid references public.customer_loyalty_accounts(id) on delete cascade,
  add column if not exists customer_phone text check (char_length(customer_phone) <= 24),
  add column if not exists customer_name text check (char_length(customer_name) <= 80);

create unique index if not exists loyalty_milestones_account_unique
  on public.loyalty_milestones(restaurant_id, loyalty_account_id, milestone_number)
  where loyalty_account_id is not null;

alter table public.loyalty_vouchers
  alter column customer_id drop not null,
  add column if not exists loyalty_account_id uuid references public.customer_loyalty_accounts(id) on delete cascade,
  add column if not exists customer_phone text check (char_length(customer_phone) <= 24);

-- 5. RLS & Grants (NO anon access to phone-grouped accounts, milestones, or vouchers!)
alter table public.customer_loyalty_accounts enable row level security;
revoke all on public.customer_loyalty_accounts from anon, authenticated;
grant select on public.customer_loyalty_accounts to authenticated;
grant all on public.customer_loyalty_accounts to service_role;

drop policy if exists customer_loyalty_accounts_select on public.customer_loyalty_accounts;
create policy customer_loyalty_accounts_select on public.customer_loyalty_accounts for select to authenticated
  using (restaurant_id = public.my_restaurant() and public.has_role(array['super_admin']::public.staff_role[]));

drop trigger if exists customer_loyalty_accounts_audit on public.customer_loyalty_accounts;
create trigger customer_loyalty_accounts_audit after insert or update or delete on public.customer_loyalty_accounts
  for each row execute function public.audit_row();

-- 6. Update place_order: require customer name + phone number for QR ordering (NO OTP, NO loyalty increment here)
drop function if exists public.place_order(text, jsonb, text, text, text);
create or replace function public.place_order(
  p_token text,
  p_items jsonb,
  p_idempotency_key text,
  p_customer_name text default null,
  p_notes text default null,
  p_customer_phone text default null
) returns jsonb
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
  v_phone_norm text;
  v_name text;
  v_pin text;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 16 and 100 then
    raise exception 'Invalid request key';
  end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
  end if;

  v_name := nullif(left(trim(coalesce(p_customer_name, '')), 80), '');
  if v_name is null then
    raise exception 'Customer name is required';
  end if;

  v_phone_norm := public.normalize_phone(p_customer_phone);
  if v_phone_norm is null then
    raise exception 'Valid phone number is required';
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

  -- Never attach staff user ids as customer_id
  if v_uid is not null and exists (select 1 from public.profiles where id = v_uid) then
    v_uid := null;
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

      insert into public.orders (restaurant_id, table_id, session_id, order_code, customer_id,
        customer_phone, customer_phone_normalized, customer_name, notes, subtotal, gst_rate, tax, total, idempotency_key)
      values (v_table.restaurant_id, v_table.id, v_session, v_code, v_uid,
        left(trim(p_customer_phone), 24), v_phone_norm, v_name, nullif(left(trim(p_notes), 300), ''),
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

  v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int) % 10000)::text, 4, '0');
  insert into public.order_handover_pins (order_id, pin_code) values (v_order.id, v_pin);

  insert into public.notifications (restaurant_id, audience, title, body, link)
  values (v_table.restaurant_id, array['kitchen','super_admin','waiter']::public.staff_role[],
    'New order ' || v_code, 'Table ' || v_table.label || ' - total ' || v_order.total, '/kitchen');

  return jsonb_build_object('order_code', v_order.order_code, 'customer_token', v_order.customer_token);
end $$;

-- 7. Update confirm_collection: preserve 007 PIN lockout + increment phone-grouped loyalty ONLY once after paid + collected
create or replace function public.confirm_collection(p_order uuid, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_pin public.order_handover_pins;
  v_role public.staff_role := public.my_role();
  v_total_completed int;
  v_account_id uuid;
  v_next_attempts int;
begin
  if not public.has_role(array['cashier','waiter','super_admin']::public.staff_role[]) then
    raise exception 'Not authorized';
  end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('ready', 'dispatched') then raise exception 'Order is not ready yet'; end if;
  if v_order.payment_status <> 'paid' then raise exception 'Payment must be verified before collection'; end if;

  select * into v_pin from public.order_handover_pins where order_id = p_order for update;
  if found and v_pin.verified_at is null and v_role = 'waiter' then
    if v_pin.attempts >= 5 then
      return jsonb_build_object(
        'ok', false, 'locked', true, 'attempts_left', 0,
        'error', 'PIN locked after 5 failed attempts. Ask Cashier or Admin to confirm handover.'
      );
    end if;
    if coalesce(trim(p_pin), '') = '' then
      return jsonb_build_object(
        'ok', false, 'locked', false, 'attempts_left', 5 - v_pin.attempts,
        'error', 'Customer 4-digit handover PIN is required'
      );
    end if;
    if trim(p_pin) <> v_pin.pin_code then
      update public.order_handover_pins set attempts = attempts + 1 where order_id = p_order
      returning attempts into v_next_attempts;

      insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
      values (v_order.restaurant_id, auth.uid(), 'PIN_FAILED', 'orders', p_order::text,
        jsonb_build_object('attempts', v_next_attempts, 'locked', v_next_attempts >= 5));

      return jsonb_build_object(
        'ok', false, 'locked', v_next_attempts >= 5, 'attempts_left', greatest(0, 5 - v_next_attempts),
        'error', case
          when v_next_attempts >= 5 then 'PIN locked after 5 failed attempts. Ask Cashier or Admin to confirm handover.'
          else 'Invalid handover PIN (' || greatest(0, 5 - v_next_attempts) || ' attempts left)'
        end
      );
    end if;
    update public.order_handover_pins set verified_at = now(), verified_by = auth.uid() where order_id = p_order;
  elsif found and v_pin.verified_at is null then
    update public.order_handover_pins set verified_at = now(), verified_by = auth.uid() where order_id = p_order;
  end if;

  update public.orders set status = 'completed', collected_at = now(), updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'COLLECTED', 'orders', p_order::text,
    jsonb_build_object('pin_verified', v_pin.order_id is not null, 'role', v_role));

  -- Increment lifetime loyalty ONLY once per paid + collected order
  if v_order.loyalty_counted_at is null then
    update public.orders set loyalty_counted_at = now() where id = p_order;

    if v_order.customer_phone_normalized is not null then
      insert into public.customer_loyalty_accounts (restaurant_id, phone_normalized, display_name, lifetime_completed_orders, updated_at)
      values (v_order.restaurant_id, v_order.customer_phone_normalized, v_order.customer_name, 1, now())
      on conflict (restaurant_id, phone_normalized) do update set
        lifetime_completed_orders = public.customer_loyalty_accounts.lifetime_completed_orders + 1,
        display_name = coalesce(excluded.display_name, public.customer_loyalty_accounts.display_name),
        updated_at = now()
      returning id, lifetime_completed_orders into v_account_id, v_total_completed;

      if v_total_completed > 0 and (v_total_completed % 10) = 0 then
        insert into public.loyalty_milestones (restaurant_id, loyalty_account_id, customer_id, customer_phone, customer_name, milestone_number, status)
        values (v_order.restaurant_id, v_account_id, v_order.customer_id, v_order.customer_phone_normalized, v_order.customer_name, v_total_completed, 'pending_review')
        on conflict (restaurant_id, loyalty_account_id, milestone_number) where loyalty_account_id is not null do nothing;

        insert into public.notifications (restaurant_id, audience, title, body, link)
        values (v_order.restaurant_id, array['super_admin']::public.staff_role[],
          'Loyalty milestone reached',
          coalesce(v_order.customer_name, v_order.customer_phone_normalized) || ' reached ' || v_total_completed || ' completed orders',
          '/admin/loyalty');
      end if;
    elsif v_order.customer_id is not null then
      -- Legacy authenticated customer orders fallback (preserves 006 behavior)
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
  end if;

  perform public.close_session_if_done(v_order.session_id);
  return jsonb_build_object('ok', true);
end $$;

-- 8. Update voucher draft creation & redemption to support phone-grouped accounts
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

  insert into public.loyalty_vouchers (restaurant_id, customer_id, loyalty_account_id, customer_phone, milestone_id, code,
    discount_amount, min_order_amount, status, created_by, expires_at)
  values (v_m.restaurant_id, v_m.customer_id, v_m.loyalty_account_id, v_m.customer_phone, v_m.id, v_code,
    round(p_discount_amount, 2), round(p_min_order_amount, 2), 'draft', auth.uid(),
    case when p_expires_days > 0 then now() + make_interval(days => p_expires_days) else null end)
  returning * into v_voucher;

  update public.loyalty_milestones set status = 'voucher_issued' where id = v_m.id;

  return jsonb_build_object('id', v_voucher.id, 'code', v_voucher.code, 'status', v_voucher.status);
end $$;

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

  -- Ownership guard: phone-grouped vouchers must match order's normalized phone; legacy customer_id vouchers must match customer_id
  if v_voucher.customer_phone is not null then
    if p_order.customer_phone_normalized is null or v_voucher.customer_phone <> p_order.customer_phone_normalized then
      raise exception 'This voucher belongs to another phone number';
    end if;
  elsif v_voucher.customer_id is not null and (p_order.customer_id is null or v_voucher.customer_id <> p_order.customer_id) then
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

-- Customer voucher redemption requires BOTH order's secret customer_token AND matching voucher owner (phone or auth uid).
-- Never allows listing vouchers or orders by phone number alone.
create or replace function public.apply_voucher_to_order(p_order_code text, p_customer_token text, p_voucher_code text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders
  where order_code = upper(trim(p_order_code))
    and customer_token = p_customer_token
  for update;
  if not found then raise exception 'Order not found'; end if;
  return public._redeem_voucher_on_order(v_order, p_voucher_code);
end $$;

revoke execute on function public.normalize_phone(text),
  public.place_order(text, jsonb, text, text, text, text),
  public.confirm_collection(uuid, text),
  public.apply_voucher_to_order(text, text, text),
  public.admin_create_voucher_draft(uuid, numeric, numeric, int) from public, anon, authenticated;

grant execute on function public.normalize_phone(text),
  public.place_order(text, jsonb, text, text, text, text),
  public.apply_voucher_to_order(text, text, text) to anon, authenticated;

grant execute on function public.confirm_collection(uuid, text),
  public.admin_create_voucher_draft(uuid, numeric, numeric, int) to authenticated;

commit;
