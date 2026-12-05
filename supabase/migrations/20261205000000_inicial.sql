-- Reservas de material — esquema para Supabase.
-- Correr uma única vez no SQL Editor do projeto (ou com `supabase db push`).

-- ---------------------------------------------------------------------------
-- Administradores
-- ---------------------------------------------------------------------------
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
-- Sem políticas: a tabela só se altera pelo SQL Editor.

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

-- "Hoje" no fuso de Portugal (o servidor corre em UTC).
create function public.today()
returns date
language sql stable set search_path = ''
as $$
  select (now() at time zone 'Europe/Lisbon')::date;
$$;

-- ---------------------------------------------------------------------------
-- Material
-- ---------------------------------------------------------------------------
create sequence public.material_code_seq;

create function public.next_material_code()
returns text
language sql volatile set search_path = ''
as $$
  select 'MAT-' || case when s.n < 10000 then lpad(s.n::text, 4, '0') else s.n::text end
  from (select nextval('public.material_code_seq') as n) s;
$$;

create table public.materials (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique default public.next_material_code()
                 check (code ~ '^[A-Za-z0-9._-]{1,40}$'),
  name           text not null check (length(btrim(name)) between 1 and 120),
  description    text not null default '',
  category       text not null default '',
  location       text not null default '',
  total_quantity integer not null default 1 check (total_quantity >= 0),
  image_url      text,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reservas
-- ---------------------------------------------------------------------------
create type public.reservation_status as enum
  ('pending', 'approved', 'picked_up', 'returned', 'rejected', 'cancelled');

create table public.reservations (
  -- O id é aleatório e serve também de referência secreta para o requisitante.
  id              uuid primary key default gen_random_uuid(),
  material_id     uuid not null references public.materials (id) on delete restrict,
  quantity        integer not null check (quantity > 0),
  requester_name  text not null,
  requester_email text not null,
  requester_phone text not null default '',
  start_date      date not null,
  end_date        date not null,
  notes           text not null default '',
  status          public.reservation_status not null default 'pending',
  picked_up_at    timestamptz,
  returned_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date >= start_date)
);

create index reservations_material_idx on public.reservations (material_id, start_date, end_date);
create index reservations_status_idx on public.reservations (status, start_date);

-- ---------------------------------------------------------------------------
-- Disponibilidade
-- ---------------------------------------------------------------------------
-- Máximo de unidades ocupadas num mesmo dia do intervalo.
-- Só ocupam stock as reservas aprovadas e as entregues; uma entrega em atraso
-- continua a ocupar até hoje.
create function public.reserved_peak(
  p_material_id uuid, p_start date, p_end date, p_exclude uuid default null
)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(max(s.total), 0)::integer
  from (
    select coalesce(sum(r.quantity), 0) as total
    from generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') as d (day)
    left join public.reservations r
      on r.material_id = p_material_id
     and r.status in ('approved', 'picked_up')
     and r.id is distinct from p_exclude
     and d.day::date >= least(r.start_date, (r.picked_up_at at time zone 'Europe/Lisbon')::date)
     and d.day::date <= case when r.status = 'picked_up'
                             then greatest(r.end_date, public.today())
                             else r.end_date end
    group by d.day
  ) s;
$$;

create function public.get_availability(p_material_id uuid, p_start date, p_end date)
returns integer
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_total integer;
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 366 then
    raise exception 'Intervalo de datas inválido.';
  end if;

  select m.total_quantity into v_total
  from public.materials m where m.id = p_material_id and m.active;

  if not found then
    return 0;
  end if;

  return greatest(v_total - public.reserved_peak(p_material_id, p_start, p_end), 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- Pedido de reserva (público, sem conta)
-- ---------------------------------------------------------------------------
create function public.create_reservation(
  p_material_id uuid,
  p_quantity    integer,
  p_name        text,
  p_email       text,
  p_phone       text,
  p_start       date,
  p_end         date,
  p_notes       text
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id    uuid;
begin
  if length(v_name) not between 2 and 120 then
    raise exception 'Indique o seu nome.';
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Indique um email válido.';
  end if;
  if length(coalesce(p_phone, '')) > 40 or length(coalesce(p_notes, '')) > 1000 then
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
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Quantidade inválida.';
  end if;

  -- get_availability devolve 0 para material inexistente ou inativo.
  if p_quantity > public.get_availability(p_material_id, p_start, p_end) then
    raise exception 'Não há unidades suficientes disponíveis nessas datas.';
  end if;

  -- Travão simples contra pedidos em massa.
  if (select count(*) from public.reservations r
      where r.requester_email = v_email and r.status = 'pending') >= 10 then
    raise exception 'Já tem 10 pedidos pendentes. Aguarde a resposta antes de fazer mais.';
  end if;

  insert into public.reservations
    (material_id, quantity, requester_name, requester_email, requester_phone,
     start_date, end_date, notes)
  values
    (p_material_id, p_quantity, v_name, v_email, btrim(coalesce(p_phone, '')),
     p_start, p_end, btrim(coalesce(p_notes, '')))
  returning id into v_id;

  return v_id;
end;
$$;

-- Consulta do estado de um pedido por quem tem a referência.
create function public.get_reservation(p_id uuid)
returns table (
  status        public.reservation_status,
  quantity      integer,
  start_date    date,
  end_date      date,
  material_name text,
  material_code text
)
language sql stable security definer set search_path = ''
as $$
  select r.status, r.quantity, r.start_date, r.end_date, m.name, m.code
  from public.reservations r
  join public.materials m on m.id = r.material_id
  where r.id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Regras ao gravar reservas (transições de estado e stock)
-- ---------------------------------------------------------------------------
create function public.check_reservation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_total integer;
  v_from  date;
  v_to    date;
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

    -- Sem alterações que mexam no stock, não há nada a verificar.
    if new.status = old.status and new.quantity = old.quantity
       and new.start_date = old.start_date and new.end_date = old.end_date
       and new.material_id = old.material_id then
      return new;
    end if;
  end if;

  if new.status not in ('approved', 'picked_up') then
    return new;
  end if;

  -- Bloqueia o material para duas aprovações simultâneas não excederem o stock.
  select m.total_quantity into v_total
  from public.materials m where m.id = new.material_id for update;

  if new.status = 'picked_up' then
    -- Entrega: o material tem de estar livre a partir de hoje.
    v_from := public.today();
    v_to   := greatest(new.end_date, public.today());
  else
    if new.end_date < public.today() then
      raise exception 'O período desta reserva já terminou.';
    end if;
    v_from := new.start_date;
    v_to   := new.end_date;
  end if;

  if public.reserved_peak(new.material_id, v_from, v_to, new.id) + new.quantity > v_total then
    raise exception 'Stock insuficiente para estas datas.';
  end if;

  return new;
end;
$$;

create trigger reservations_check
  before insert or update on public.reservations
  for each row execute function public.check_reservation();

create function public.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger materials_touch
  before update on public.materials
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Permissões e Row Level Security
-- ---------------------------------------------------------------------------
alter table public.materials enable row level security;
alter table public.reservations enable row level security;

revoke all on public.admins, public.materials, public.reservations from anon, authenticated;
grant select on public.materials to anon, authenticated;
grant insert, update, delete on public.materials to authenticated;
grant select, insert, update, delete on public.reservations to authenticated;
revoke all on sequence public.material_code_seq from anon;
grant usage on sequence public.material_code_seq to authenticated;
revoke execute on function public.next_material_code() from public, anon;
grant execute on function public.next_material_code() to authenticated;

-- Funções internas: não podem ser chamadas pela API.
revoke execute on function public.reserved_peak(uuid, date, date, uuid) from public, anon, authenticated;
revoke execute on function public.check_reservation() from public, anon, authenticated;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.get_availability(uuid, date, date) to anon, authenticated;
grant execute on function public.create_reservation(uuid, integer, text, text, text, date, date, text) to anon, authenticated;
grant execute on function public.get_reservation(uuid) to anon, authenticated;

create policy materials_read on public.materials
  for select to anon, authenticated
  using (active or public.is_admin());

create policy materials_admin_insert on public.materials
  for insert to authenticated with check (public.is_admin());

create policy materials_admin_update on public.materials
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy materials_admin_delete on public.materials
  for delete to authenticated using (public.is_admin());

create policy reservations_admin_all on public.reservations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Fotografias do material (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materials', 'materials', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy materials_images_select on storage.objects
  for select to authenticated using (bucket_id = 'materials' and public.is_admin());

create policy materials_images_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'materials' and public.is_admin());

create policy materials_images_delete on storage.objects
  for delete to authenticated using (bucket_id = 'materials' and public.is_admin());
