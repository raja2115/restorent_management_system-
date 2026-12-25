-- RestroFlow triggers and workflow RPCs
begin;

-- New auth users get a profile only when a server-controlled role is present in app_metadata
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role text := new.raw_app_meta_data ->> 'role';
declare v_restaurant uuid;
begin
  if v_role is null or v_role not in ('super_admin','kitchen','cashier','waiter') then
    return new;
  end if;
  v_restaurant := coalesce((new.raw_app_meta_data ->> 'restaurant_id')::uuid,
    (select id from public.restaurants order by created_at limit 1));
  insert into public.profiles (id, restaurant_id, full_name, email, role)
  values (new.id, v_restaurant, new.raw_user_meta_data ->> 'full_name', new.email, v_role::public.staff_role)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Fill restaurant_id from the acting staff member when omitted
create function public.set_restaurant_id() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.restaurant_id is null then new.restaurant_id := public.my_restaurant(); end if;
  return new;
end $$;

-- Generic audit trail
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values ((v_row ->> 'restaurant_id')::uuid, auth.uid(), tg_op, tg_table_name, v_row ->> 'id',
    case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)) else v_row end);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['categories','menu_items','dining_tables','inventory_items','recipes','suppliers','purchases','expenses'] loop
    execute format('create trigger %1$s_set_restaurant before insert on public.%1$s for each row execute function public.set_restaurant_id()', t);
  end loop;
  foreach t in array array['restaurants','profiles','categories','menu_items','dining_tables','inventory_items','recipes','suppliers','purchases','expenses','payments'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Purchases add stock
create function public.apply_purchase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.inventory_item_id is not null then
    update public.inventory_items set quantity = quantity + new.quantity, updated_at = now()
    where id = new.inventory_item_id and restaurant_id = new.restaurant_id;
  end if;
  return new;
end $$;
create trigger purchases_apply after insert on public.purchases for each row execute function public.apply_purchase();

-- Low stock alerts
create function public.low_stock_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.quantity <= new.low_stock_threshold and (tg_op = 'INSERT' or old.quantity > old.low_stock_threshold) then
    insert into public.notifications (restaurant_id, audience, title, body, link)
    values (new.restaurant_id, array['super_admin']::public.staff_role[], 'Low stock: ' || new.name,
      new.quantity || ' ' || new.unit || ' left (threshold ' || new.low_stock_threshold || ')', '/admin/inventory');
  end if;
  return new;
end $$;
create trigger inventory_low_stock after insert or update of quantity on public.inventory_items
  for each row execute function public.low_stock_alert();

-- ===== Customer RPCs (anon) =====
create function public.get_table_menu(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_table public.dining_tables;
begin
  select * into v_table from public.dining_tables where qr_token = p_token and is_active;
  if not found then return null; end if;
  return jsonb_build_object(
    'restaurant', (select jsonb_build_object('name', r.name, 'gst_rate', r.gst_rate, 'address', r.address)
                   from public.restaurants r where r.id = v_table.restaurant_id),
    'table', jsonb_build_object('label', v_table.label),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order, c.name)
                   from public.categories c where c.restaurant_id = v_table.restaurant_id and c.is_active), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'category_id', m.category_id, 'name', m.name,
                     'description', m.description, 'price', m.price, 'image_url', m.image_url, 'is_veg', m.is_veg) order by m.name)
                   from public.menu_items m left join public.categories c on c.id = m.category_id
                   where m.restaurant_id = v_table.restaurant_id and m.is_available and coalesce(c.is_active, true)), '[]'::jsonb)
  );
end $$;

create function public.place_order(p_token text, p_items jsonb, p_idempotency_key text,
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
  v_line record;
  v_count int;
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

  select id into v_session from public.table_sessions where table_id = v_table.id and status = 'open';
  if v_session is null then
    insert into public.table_sessions (restaurant_id, table_id) values (v_table.restaurant_id, v_table.id) returning id into v_session;
  end if;
  update public.dining_tables set status = 'occupied' where id = v_table.id;

  loop
    v_code := 'RF' || upper(encode(extensions.gen_random_bytes(3), 'hex'));
    exit when not exists (select 1 from public.orders where order_code = v_code);
  end loop;

  insert into public.orders (restaurant_id, table_id, session_id, order_code, customer_name, notes,
    subtotal, gst_rate, tax, total, idempotency_key)
  values (v_table.restaurant_id, v_table.id, v_session, v_code, nullif(left(trim(p_customer_name), 80), ''),
    nullif(left(trim(p_notes), 300), ''), v_subtotal, v_gst, round(v_subtotal * v_gst / 100, 2),
    v_subtotal + round(v_subtotal * v_gst / 100, 2), p_idempotency_key)
  returning * into v_order;

  insert into public.order_items (order_id, menu_item_id, name, unit_price, quantity, line_total, instructions)
  select v_order.id, menu_item_id, name, price, quantity, price * quantity, instructions from _lines;

  insert into public.notifications (restaurant_id, audience, title, body, link)
  values (v_table.restaurant_id, array['kitchen','super_admin','waiter']::public.staff_role[],
    'New order ' || v_code, 'Table ' || v_table.label || ' - total ' || v_order.total, '/kitchen');

  return jsonb_build_object('order_code', v_order.order_code, 'customer_token', v_order.customer_token);
end $$;

create function public.get_customer_order(p_code text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where order_code = p_code and customer_token = p_token;
  if not found then return null; end if;
  return jsonb_build_object(
    'order', jsonb_build_object('id', v_order.id, 'order_code', v_order.order_code, 'status', v_order.status,
      'payment_status', v_order.payment_status, 'subtotal', v_order.subtotal, 'discount', v_order.discount,
      'gst_rate', v_order.gst_rate, 'tax', v_order.tax, 'total', v_order.total, 'customer_name', v_order.customer_name,
      'notes', v_order.notes, 'created_at', v_order.created_at, 'collected_at', v_order.collected_at),
    'table', (select jsonb_build_object('label', t.label) from public.dining_tables t where t.id = v_order.table_id),
    'restaurant', (select jsonb_build_object('name', r.name, 'gstin', r.gstin, 'address', r.address, 'phone', r.phone)
                   from public.restaurants r where r.id = v_order.restaurant_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity, 'unit_price', i.unit_price,
                 'line_total', i.line_total, 'instructions', i.instructions)) from public.order_items i where i.order_id = v_order.id), '[]'::jsonb),
    'payment', (select jsonb_build_object('method', p.method, 'amount', p.amount, 'verified_at', p.verified_at, 'reference', p.reference)
                from public.payments p where p.order_id = v_order.id and p.status = 'verified')
  );
end $$;

-- ===== Staff RPCs =====
create function public.close_session_if_done(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_session is null then return; end if;
  if not exists (select 1 from public.orders where session_id = p_session
                 and not (status = 'cancelled' or (status = 'completed' and payment_status = 'paid'))) then
    update public.table_sessions set status = 'closed', closed_at = now() where id = p_session and status = 'open';
    update public.dining_tables t set status = 'free' from public.table_sessions s
      where s.id = p_session and t.id = s.table_id
        and not exists (select 1 from public.table_sessions o where o.table_id = t.id and o.status = 'open');
  end if;
end $$;

create function public.adjust_stock_for_order(p_order uuid, p_direction int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_need record;
begin
  for v_need in
    select r.inventory_item_id, inv.name, sum(r.quantity * oi.quantity) as qty
    from public.order_items oi
    join public.recipes r on r.menu_item_id = oi.menu_item_id
    join public.inventory_items inv on inv.id = r.inventory_item_id
    where oi.order_id = p_order
    group by r.inventory_item_id, inv.name
  loop
    if p_direction < 0 then
      update public.inventory_items set quantity = quantity - v_need.qty, updated_at = now()
      where id = v_need.inventory_item_id and quantity >= v_need.qty;
      if not found then raise exception 'Insufficient stock: %', v_need.name; end if;
    else
      update public.inventory_items set quantity = quantity + v_need.qty, updated_at = now() where id = v_need.inventory_item_id;
    end if;
  end loop;
end $$;

create function public.kitchen_set_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_allowed boolean; v_label text;
begin
  if not public.has_role(array['kitchen','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  v_allowed := (v_order.status = 'new' and p_status = 'accepted')
            or (v_order.status = 'accepted' and p_status = 'preparing')
            or (v_order.status = 'preparing' and p_status = 'ready');
  if not v_allowed then raise exception 'Cannot move order from % to %', v_order.status, p_status; end if;
  if p_status = 'accepted' then perform public.adjust_stock_for_order(p_order, -1); end if;
  update public.orders set status = p_status, updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'STATUS', 'orders', p_order::text, jsonb_build_object('from', v_order.status, 'to', p_status));
  if p_status = 'ready' then
    select label into v_label from public.dining_tables where id = v_order.table_id;
    insert into public.notifications (restaurant_id, audience, title, body, link)
    values (v_order.restaurant_id, array['cashier','waiter','super_admin']::public.staff_role[],
      'Order ' || v_order.order_code || ' is ready', 'Table ' || coalesce(v_label, '-'), '/cashier');
  end if;
end $$;

create function public.admin_cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.payment_status = 'paid' or v_order.status in ('completed','cancelled') then
    raise exception 'Paid, completed or cancelled orders cannot be cancelled';
  end if;
  if v_order.status in ('accepted','preparing','ready') then perform public.adjust_stock_for_order(p_order, 1); end if;
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'CANCEL', 'orders', p_order::text, jsonb_build_object('from', v_order.status));
  perform public.close_session_if_done(v_order.session_id);
end $$;

create function public.cashier_apply_discount(p_order uuid, p_discount numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_tax numeric;
begin
  if not public.has_role(array['cashier','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.payment_status = 'paid' or v_order.status = 'cancelled' then raise exception 'Order is already settled'; end if;
  if p_discount is null or p_discount < 0 or p_discount > v_order.subtotal then raise exception 'Invalid discount'; end if;
  if exists (select 1 from public.payments where order_id = p_order and status = 'pending') then
    raise exception 'An online payment is in progress for this order';
  end if;
  v_tax := round((v_order.subtotal - round(p_discount, 2)) * v_order.gst_rate / 100, 2);
  update public.orders set discount = round(p_discount, 2), tax = v_tax,
    total = v_order.subtotal - round(p_discount, 2) + v_tax, updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'DISCOUNT', 'orders', p_order::text, jsonb_build_object('discount', p_discount));
end $$;

create function public.cashier_record_payment(p_order uuid, p_method public.payment_method, p_amount numeric, p_reference text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['cashier','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  if p_method = 'online' then raise exception 'Online payments are verified by the payment gateway'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = 'cancelled' then raise exception 'Order is cancelled'; end if;
  if v_order.payment_status = 'paid' then raise exception 'Order is already paid'; end if;
  if p_amount is null or round(p_amount, 2) <> v_order.total then raise exception 'Amount must equal the bill total %', v_order.total; end if;
  if p_method in ('upi','card') and coalesce(trim(p_reference), '') = '' then raise exception 'Transaction reference is required'; end if;
  insert into public.payments (restaurant_id, order_id, method, amount, status, reference, verified_by, verified_at)
  values (v_order.restaurant_id, p_order, p_method, v_order.total, 'verified', nullif(left(trim(p_reference), 120), ''), auth.uid(), now());
  update public.orders set payment_status = 'paid', updated_at = now() where id = p_order;
  perform public.close_session_if_done(v_order.session_id);
end $$;

create function public.confirm_collection(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['cashier','waiter','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status <> 'ready' then raise exception 'Order is not ready yet'; end if;
  if v_order.payment_status <> 'paid' then raise exception 'Payment must be verified before collection'; end if;
  update public.orders set status = 'completed', collected_at = now(), updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'COLLECTED', 'orders', p_order::text, null);
  perform public.close_session_if_done(v_order.session_id);
end $$;

-- Gateway-verified online payment (service role only, called after signature verification)
create function public.record_online_payment(p_provider_order_id text, p_provider_payment_id text, p_amount numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_pay public.payments; v_order public.orders;
begin
  select * into v_pay from public.payments where provider_order_id = p_provider_order_id for update;
  if not found then raise exception 'Unknown payment'; end if;
  if v_pay.status = 'verified' then return; end if;
  select * into v_order from public.orders where id = v_pay.order_id for update;
  if v_order.payment_status = 'paid' then
    update public.payments set status = 'failed', provider_payment_id = p_provider_payment_id where id = v_pay.id;
    return;
  end if;
  if round(p_amount, 2) <> v_pay.amount or v_pay.amount <> v_order.total then raise exception 'Amount mismatch'; end if;
  update public.payments set status = 'verified', provider_payment_id = p_provider_payment_id, verified_at = now() where id = v_pay.id;
  update public.orders set payment_status = 'paid', updated_at = now() where id = v_order.id;
  insert into public.notifications (restaurant_id, audience, title, body, link)
  values (v_order.restaurant_id, array['cashier','super_admin']::public.staff_role[],
    'Online payment received', v_order.order_code || ' - ' || v_order.total, '/cashier');
  perform public.close_session_if_done(v_order.session_id);
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_restaurant(), public.has_role(public.staff_role[]), public.my_role() to authenticated;
grant execute on function public.get_table_menu(text), public.place_order(text, jsonb, text, text, text),
  public.get_customer_order(text, text) to anon, authenticated;
grant execute on function public.kitchen_set_status(uuid, public.order_status), public.admin_cancel_order(uuid),
  public.cashier_apply_discount(uuid, numeric), public.cashier_record_payment(uuid, public.payment_method, numeric, text),
  public.confirm_collection(uuid) to authenticated;
grant execute on all functions in schema public to service_role;

-- Realtime for staff dashboards (RLS applies)
alter publication supabase_realtime add table public.orders, public.notifications;

-- Menu image storage
insert into storage.buckets (id, name, public) values ('menu-images', 'menu-images', true) on conflict (id) do nothing;
create policy menu_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and public.has_role(array['super_admin']::public.staff_role[]));
create policy menu_images_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'menu-images' and public.has_role(array['super_admin']::public.staff_role[]));
create policy menu_images_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and public.has_role(array['super_admin']::public.staff_role[]));

commit;
