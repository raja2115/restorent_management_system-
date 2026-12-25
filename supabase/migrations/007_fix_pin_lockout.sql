-- RestroFlow 007: Fix handover PIN lockout rollback bug in confirm_collection.
-- Previously RAISE EXCEPTION rolled back the `attempts = attempts + 1` update.
-- Returning jsonb { ok: false, error, locked, attempts_left } commits the failed attempt counter
-- while still refusing to complete the order or release the table.
-- Does NOT modify migrations 001-006. Run once in Supabase SQL Editor.
begin;

drop function if exists public.confirm_collection(uuid, text);

create or replace function public.confirm_collection(p_order uuid, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_pin public.order_handover_pins;
  v_role public.staff_role := public.my_role();
  v_total_completed int;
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
        'ok', false,
        'locked', true,
        'attempts_left', 0,
        'error', 'PIN locked after 5 failed attempts. Ask Cashier or Admin to confirm handover.'
      );
    end if;
    if coalesce(trim(p_pin), '') = '' then
      return jsonb_build_object(
        'ok', false,
        'locked', false,
        'attempts_left', 5 - v_pin.attempts,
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
        'ok', false,
        'locked', v_next_attempts >= 5,
        'attempts_left', greatest(0, 5 - v_next_attempts),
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
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.confirm_collection(uuid, text) from public, anon;
grant execute on function public.confirm_collection(uuid, text) to authenticated;

commit;
