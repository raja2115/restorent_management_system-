-- Add 'dispatched' status for kitchen handoff while preserving 001/002/003/004.
-- Note: ALTER TYPE ADD VALUE runs before functions so PostgreSQL commits the enum value first.
alter type public.order_status add value if not exists 'dispatched' after 'ready';

create or replace function public.kitchen_set_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_allowed boolean; v_label text;
begin
  if not public.has_role(array['kitchen','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  v_allowed := (v_order.status = 'new' and p_status = 'accepted')
            or (v_order.status = 'accepted' and p_status = 'preparing')
            or (v_order.status = 'preparing' and p_status = 'ready')
            or (v_order.status = 'ready' and p_status = 'dispatched');
  if not v_allowed then raise exception 'Cannot move order from % to %', v_order.status, p_status; end if;
  if p_status = 'accepted' then perform public.adjust_stock_for_order(p_order, -1); end if;
  update public.orders set status = p_status, updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'STATUS', 'orders', p_order::text, jsonb_build_object('from', v_order.status, 'to', p_status));
  if p_status in ('ready', 'dispatched') then
    select label into v_label from public.dining_tables where id = v_order.table_id;
    insert into public.notifications (restaurant_id, audience, title, body, link)
    values (v_order.restaurant_id, array['cashier','waiter','super_admin']::public.staff_role[],
      'Order ' || v_order.order_code || ' is ' || p_status::text, 'Table ' || coalesce(v_label, '-'), '/waiter');
  end if;
end $$;

create or replace function public.confirm_collection(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['cashier','waiter','super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('ready', 'dispatched') then raise exception 'Order is not ready yet'; end if;
  if v_order.payment_status <> 'paid' then raise exception 'Payment must be verified before collection'; end if;
  update public.orders set status = 'completed', collected_at = now(), updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'COLLECTED', 'orders', p_order::text, null);
  perform public.close_session_if_done(v_order.session_id);
end $$;

create or replace function public.admin_cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  if not public.has_role(array['super_admin']::public.staff_role[]) then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order and restaurant_id = public.my_restaurant() for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.payment_status = 'paid' or v_order.status in ('completed','cancelled') then
    raise exception 'Paid, completed or cancelled orders cannot be cancelled';
  end if;
  if v_order.status in ('accepted','preparing','ready','dispatched') then perform public.adjust_stock_for_order(p_order, 1); end if;
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, details)
  values (v_order.restaurant_id, auth.uid(), 'CANCEL', 'orders', p_order::text, jsonb_build_object('from', v_order.status));
  perform public.close_session_if_done(v_order.session_id);
end $$;
