-- Enforce one active order per table, serialize idempotency retries, and expose table status in get_table_menu.
-- Do NOT re-run 001_schema.sql or 002_functions.sql.
begin;

-- Partial unique index guarantees at most one active (unsettled/uncompleted) order per table.
create unique index if not exists orders_one_active_per_table
  on public.orders(table_id)
  where table_id is not null
    and not (status = 'cancelled' or (status = 'completed' and payment_status = 'paid'));

create or replace function public.get_table_menu(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_table public.dining_tables;
  v_occupied boolean;
begin
  select * into v_table from public.dining_tables where qr_token = p_token and is_active;
  if not found then return null; end if;

  v_occupied := v_table.status = 'occupied' or exists (
    select 1 from public.orders o
    where o.table_id = v_table.id
      and not (o.status = 'cancelled' or (o.status = 'completed' and o.payment_status = 'paid'))
  );

  return jsonb_build_object(
    'restaurant', (select jsonb_build_object('name', r.name, 'gst_rate', r.gst_rate, 'address', r.address)
                   from public.restaurants r where r.id = v_table.restaurant_id),
    'table', jsonb_build_object('label', v_table.label, 'status', case when v_occupied then 'occupied' else 'free' end),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order, c.name)
                   from public.categories c where c.restaurant_id = v_table.restaurant_id and c.is_active), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'category_id', m.category_id, 'name', m.name,
                     'description', m.description, 'price', m.price, 'image_url', m.image_url, 'is_veg', m.is_veg) order by m.name)
                   from public.menu_items m left join public.categories c on c.id = m.category_id
                   where m.restaurant_id = v_table.restaurant_id and m.is_available and coalesce(c.is_active, true)), '[]'::jsonb)
  );
end $$;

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
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 16 and 100 then
    raise exception 'Invalid request key';
  end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
  end if;

  -- Lock the table row first to serialize concurrent submissions and retries for this table.
  select * into v_table from public.dining_tables where qr_token = p_token and is_active for update;
  if not found then raise exception 'Invalid table QR code'; end if;

  -- Re-check idempotency after acquiring the table lock in case a concurrent retry just committed.
  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_code', v_existing.order_code, 'customer_token', v_existing.customer_token);
  end if;

  -- Enforce one active order per table until payment is verified AND collection is confirmed.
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

      insert into public.orders (restaurant_id, table_id, session_id, order_code, customer_name, notes,
        subtotal, gst_rate, tax, total, idempotency_key)
      values (v_table.restaurant_id, v_table.id, v_session, v_code, nullif(left(trim(p_customer_name), 80), ''),
        nullif(left(trim(p_notes), 300), ''), v_subtotal, v_gst, round(v_subtotal * v_gst / 100, 2),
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

  insert into public.notifications (restaurant_id, audience, title, body, link)
  values (v_table.restaurant_id, array['kitchen','super_admin','waiter']::public.staff_role[],
    'New order ' || v_code, 'Table ' || v_table.label || ' - total ' || v_order.total, '/kitchen');

  return jsonb_build_object('order_code', v_order.order_code, 'customer_token', v_order.customer_token);
end $$;

commit;
