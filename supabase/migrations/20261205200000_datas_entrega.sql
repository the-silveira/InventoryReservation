-- Datas de entrega e de devolução, marcadas pelo administrador ao aprovar.
-- Correr no SQL Editor depois das três migrações anteriores, uma única vez.

begin;

alter table public.reservations
  add column pickup_date date,  -- quando o material é entregue
  add column return_date date;  -- até quando tem de ser devolvido

-- Reservas já aprovadas: ficam com as datas que tinham sido pedidas.
update public.reservations
set pickup_date = start_date, return_date = end_date
where status in ('approved', 'picked_up', 'returned');

alter table public.reservations
  add constraint reservations_delivery_check check (
    (pickup_date is null) = (return_date is null) and return_date >= pickup_date
  );

-- O stock passa a contar da data de entrega à data de devolução.
create or replace function public.reserved_peak(
  p_material_id uuid, p_start date, p_end date, p_exclude uuid default null
)
returns integer
language sql stable security definer set search_path = ''
as $$
  with busy as (
    select i.quantity,
           least(coalesce(r.pickup_date, r.start_date),
                 (r.picked_up_at at time zone 'Europe/Lisbon')::date) as first_day,
           case when r.status = 'picked_up'
                then greatest(coalesce(r.return_date, r.end_date), public.today())
                else coalesce(r.return_date, r.end_date) end as last_day
    from public.reservation_items i
    join public.reservations r on r.id = i.reservation_id
    where i.material_id = p_material_id
      and r.status in ('approved', 'picked_up')
      and r.id is distinct from p_exclude
  )
  select coalesce(max(s.total), 0)::integer
  from (
    select coalesce(sum(b.quantity), 0) as total
    from generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') as d (day)
    left join busy b on d.day::date between b.first_day and b.last_day
    group by d.day
  ) s;
$$;

create or replace function public.check_reservation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_item record;
  v_from date;
  v_to   date;
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();

    if new.status <> old.status and not (
         (old.status = 'pending'   and new.status in ('approved', 'rejected', 'cancelled'))
      or (old.status = 'approved'  and new.status in ('picked_up', 'cancelled'))
      or (old.status = 'picked_up' and new.status = 'returned')
    ) then
      raise exception 'Mudança de estado não permitida (% → %).', old.status, new.status;
    end if;

    if new.status = 'picked_up' and old.status <> 'picked_up' then
      new.picked_up_at := now();
    end if;
    if new.status = 'returned' and old.status <> 'returned' then
      new.returned_at := now();
    end if;

    if new.status = old.status
       and new.start_date = old.start_date and new.end_date = old.end_date
       and new.pickup_date is not distinct from old.pickup_date
       and new.return_date is not distinct from old.return_date then
      return new;
    end if;
  end if;

  if new.status not in ('approved', 'picked_up') then
    return new;
  end if;

  -- Sem datas indicadas, valem as que foram pedidas.
  new.pickup_date := coalesce(new.pickup_date, new.start_date);
  new.return_date := coalesce(new.return_date, new.end_date);

  if new.return_date < new.pickup_date then
    raise exception 'A devolução não pode ser antes da entrega.';
  end if;
  if new.return_date - new.pickup_date > 180 then
    raise exception 'Entre a entrega e a devolução só podem passar 180 dias.';
  end if;

  if new.status = 'picked_up' then
    v_from := public.today();
    v_to   := greatest(new.return_date, public.today());
  else
    if new.return_date < public.today() then
      raise exception 'A data de devolução já passou.';
    end if;
    v_from := new.pickup_date;
    v_to   := new.return_date;
  end if;

  -- Bloqueia os materiais (sempre pela mesma ordem) contra aprovações simultâneas.
  for v_item in
    select m.id, m.name, m.total_quantity, i.quantity
    from public.reservation_items i
    join public.materials m on m.id = i.material_id
    where i.reservation_id = new.id
    order by m.id
    for update of m
  loop
    if public.reserved_peak(v_item.id, v_from, v_to, new.id) + v_item.quantity
       > v_item.total_quantity then
      raise exception 'Stock insuficiente de "%" para estas datas.', v_item.name;
    end if;
  end loop;

  return new;
end;
$$;

-- Quem pediu passa a ver as datas marcadas.
drop function public.my_reservations();

create function public.my_reservations()
returns table (
  id          uuid,
  name        text,
  status      public.reservation_status,
  start_date  date,
  end_date    date,
  pickup_date date,
  return_date date,
  notes       text,
  items       jsonb
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.status, r.start_date, r.end_date, r.pickup_date, r.return_date, r.notes,
         coalesce(
           (select jsonb_agg(
                     jsonb_build_object('quantity', i.quantity, 'name', m.name, 'code', m.code)
                     order by m.name)
            from public.reservation_items i
            join public.materials m on m.id = i.material_id
            where i.reservation_id = r.id),
           '[]'::jsonb)
  from public.reservations r
  where r.user_id = auth.uid()
    and exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.active)
  order by r.created_at desc;
$$;

revoke execute on function public.my_reservations() from public, anon;
grant execute on function public.my_reservations() to authenticated;

commit;
