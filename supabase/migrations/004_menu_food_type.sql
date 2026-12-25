-- Add food_type ('veg' | 'non_veg' | 'egg') to menu_items while keeping is_veg synchronized.
-- Preserves existing menu data and 001/002/003 migrations. Do NOT re-run 001/002/003.
begin;

alter table public.menu_items
  add column if not exists food_type text;

update public.menu_items
  set food_type = case when is_veg then 'veg' else 'non_veg' end
  where food_type is null;

alter table public.menu_items
  alter column food_type set default 'veg',
  alter column food_type set not null;

alter table public.menu_items
  drop constraint if exists menu_items_food_type_check;

alter table public.menu_items
  add constraint menu_items_food_type_check check (food_type in ('veg', 'non_veg', 'egg'));

create or replace function public.sync_menu_item_food_type() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.food_type is null then
      new.food_type := case when coalesce(new.is_veg, true) then 'veg' else 'non_veg' end;
    elsif new.food_type = 'veg' and new.is_veg = false then
      new.food_type := 'non_veg';
    end if;
    new.is_veg := (new.food_type = 'veg');
  else
    if new.food_type is distinct from old.food_type then
      new.is_veg := (new.food_type = 'veg');
    elsif new.is_veg is distinct from old.is_veg then
      new.food_type := case when new.is_veg then 'veg' else 'non_veg' end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists menu_items_sync_food_type on public.menu_items;
create trigger menu_items_sync_food_type
  before insert or update on public.menu_items
  for each row execute function public.sync_menu_item_food_type();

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
                     'description', m.description, 'price', m.price, 'image_url', m.image_url,
                     'is_veg', m.is_veg, 'food_type', m.food_type) order by m.name)
                   from public.menu_items m left join public.categories c on c.id = m.category_id
                   where m.restaurant_id = v_table.restaurant_id and m.is_available and coalesce(c.is_active, true)), '[]'::jsonb)
  );
end $$;

commit;
