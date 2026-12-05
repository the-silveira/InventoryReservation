-- Reservas em conjunto: um pedido tem nome, datas e vários materiais.
-- Correr no SQL Editor depois das duas migrações anteriores, uma única vez.
-- Os pedidos já existentes passam a conjuntos de um só material.

begin;

drop trigger reservations_check on public.reservations;
drop function public.check_reservation();

-- ---------------------------------------------------------------------------
-- Materiais de cada reserva
-- ---------------------------------------------------------------------------
create table public.reservation_items (
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  material_id    uuid not null references public.materials (id) on delete restrict,
  quantity       integer not null check (quantity > 0),
  primary key (reservation_id, material_id)
);
create index reservation_items_material_idx on public.reservation_items (material_id);

insert into public.reservation_items (reservation_id, material_id, quantity)
select r.id, r.material_id, r.quantity from public.reservations r;

alter table public.reservations add column name text;
update public.reservations r
set name = left('Reserva de ' || m.name, 120)
from public.materials m
where m.id = r.material_id;
alter table public.reservations
  alter column name set not null,
  add constraint reservations_name_check check (length(btrim(name)) between 2 and 120),
  drop column material_id,
  drop column quantity;

-- ---------------------------------------------------------------------------
-- Disponibilidade
-- ---------------------------------------------------------------------------
-- Máximo de unidades ocupadas num mesmo dia do intervalo.
create or replace function public.reserved_peak(
  p_material_id uuid, p_start date, p_end date, p_exclude uuid default null
)
returns integer
language sql stable security definer set search_path = ''
as $$
  with busy as (
    select i.quantity,
           least(r.start_date, (r.picked_up_at at time zone 'Europe/Lisbon')::date) as first_day,
           case when r.status = 'picked_up'
                then greatest(r.end_date, public.today())
                else r.end_date end as last_day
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

-- ---------------------------------------------------------------------------
-- Regras ao mudar de estado: o conjunto avança todo ou não avança
-- ---------------------------------------------------------------------------
create function public.check_reservation()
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
       and new.start_date = old.start_date and new.end_date = old.end_date then
      return new;
    end if;
  end if;

  if new.status not in ('approved', 'picked_up') then
    return new;
  end if;

  if new.status = 'picked_up' then
    v_from := public.today();
    v_to   := greatest(new.end_date, public.today());
  else
    if new.end_date < public.today() then
      raise exception 'O período desta reserva já terminou.';
    end if;
    v_from := new.start_date;
    v_to   := new.end_date;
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

create trigger reservations_check
  before insert or update on public.reservations
  for each row execute function public.check_reservation();

-- ---------------------------------------------------------------------------
-- Pedido
-- ---------------------------------------------------------------------------
drop function public.create_reservation(uuid, integer, date, date, text);

-- p_items: [{"material_id": "...", "quantity": 2}, ...]
create function public.create_reservation(
  p_name  text,
  p_start date,
  p_end   date,
  p_notes text,
  p_items jsonb
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_name    text := btrim(coalesce(p_name, ''));
  v_item    record;
  v_id      uuid;
begin
  select * into v_profile
  from public.profiles p where p.user_id = auth.uid() and p.active;

  if not found then
    raise exception 'Entre com uma conta ativa para pedir material.';
  end if;
  if length(v_name) not between 2 and 120 then
    raise exception 'Dê um nome à reserva.';
  end if;
  if length(coalesce(p_notes, '')) > 1000 then
    raise exception 'Texto demasiado longo.';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Intervalo de datas inválido.';
  end if;
  if p_start < public.today() then
    raise exception 'A data de início já passou.';
  end if;
  if p_start > public.today() + 365 or p_end - p_start > 90 then
    raise exception 'Só é possível reservar até 90 dias, com um ano de antecedência.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Escolha pelo menos um material.';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'No máximo 50 materiais por reserva.';
  end if;
  if (select count(*) <> count(distinct x.material_id)
      from jsonb_to_recordset(p_items) as x (material_id uuid)) then
    raise exception 'O mesmo material aparece duas vezes.';
  end if;

  for v_item in
    select x.material_id, x.quantity, m.name
    from jsonb_to_recordset(p_items) as x (material_id uuid, quantity integer)
    left join public.materials m on m.id = x.material_id and m.active
  loop
    if v_item.name is null then
      raise exception 'Um dos materiais já não está disponível.';
    end if;
    if v_item.quantity is null or v_item.quantity < 1 then
      raise exception 'Quantidade inválida.';
    end if;
    if v_item.quantity > public.get_availability(v_item.material_id, p_start, p_end) then
      raise exception 'Não há unidades suficientes de "%" nessas datas.', v_item.name;
    end if;
  end loop;

  if (select count(*) from public.reservations r
      where r.user_id = v_profile.user_id and r.status = 'pending') >= 10 then
    raise exception 'Já tem 10 pedidos pendentes. Aguarde a resposta antes de fazer mais.';
  end if;

  insert into public.reservations
    (user_id, name, requester_name, requester_email, requester_phone,
     start_date, end_date, notes)
  values
    (v_profile.user_id, v_name, v_profile.name, v_profile.email, v_profile.phone,
     p_start, p_end, btrim(coalesce(p_notes, '')))
  returning id into v_id;

  insert into public.reservation_items (reservation_id, material_id, quantity)
  select v_id, x.material_id, x.quantity
  from jsonb_to_recordset(p_items) as x (material_id uuid, quantity integer);

  return v_id;
end;
$$;

drop function public.my_reservations();

create function public.my_reservations()
returns table (
  id         uuid,
  name       text,
  status     public.reservation_status,
  start_date date,
  end_date   date,
  notes      text,
  items      jsonb
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.status, r.start_date, r.end_date, r.notes,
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

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
-- Pedidos e respetivos materiais só se criam por create_reservation.
revoke insert on public.reservations from authenticated;

alter table public.reservation_items enable row level security;
revoke all on public.reservation_items from anon, authenticated;
grant select on public.reservation_items to authenticated;

create policy reservation_items_admin_read on public.reservation_items
  for select to authenticated using (public.is_admin());

revoke execute on function public.check_reservation() from public, anon, authenticated;
revoke execute on function public.create_reservation(text, date, date, text, jsonb) from public, anon;
revoke execute on function public.my_reservations() from public, anon;
grant execute on function public.create_reservation(text, date, date, text, jsonb) to authenticated;
grant execute on function public.my_reservations() to authenticated;

commit;
