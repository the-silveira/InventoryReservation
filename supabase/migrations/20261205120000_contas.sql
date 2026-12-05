-- Contas: só um administrador as cria, e para pedir material é preciso entrar.
-- Correr no SQL Editor depois de 20261205000000_inicial.sql.

-- ---------------------------------------------------------------------------
-- Perfis (substituem a tabela "admins")
-- ---------------------------------------------------------------------------
-- Ter um utilizador no Supabase Auth não chega: sem perfil não há acesso.
create table public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 2 and 120),
  email      text not null,
  phone      text not null default '' check (length(phone) <= 40),
  role       text not null default 'user' check (role in ('admin', 'user')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.profiles (user_id, name, email, role)
select a.user_id, 'Administrador', coalesce(u.email, ''), 'admin'
from public.admins a
join auth.users u on u.id = a.user_id;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role = 'admin' and p.active
  );
$$;

drop table public.admins;

-- Primeiro administrador: só pode ser chamada pelo SQL Editor.
create function public.criar_admin(p_email text, p_name text default 'Administrador')
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id    uuid;
  v_email text;
begin
  select u.id, u.email into v_id, v_email
  from auth.users u where lower(u.email) = lower(btrim(p_email));

  if v_id is null then
    raise exception 'Não existe o utilizador %. Crie-o primeiro em Authentication → Users.', p_email;
  end if;

  insert into public.profiles (user_id, name, email, role)
  values (v_id, p_name, v_email, 'admin')
  on conflict (user_id) do update set role = 'admin', active = true;

  return v_email || ' é agora administrador.';
end;
$$;

-- ---------------------------------------------------------------------------
-- Gestão de contas pelo backoffice
-- ---------------------------------------------------------------------------
-- A conta de acesso é criada pela função "contas"; aqui fica o perfil.
create function public.admin_create_profile(
  p_user_id uuid, p_name text, p_phone text, p_role text
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  insert into public.profiles (user_id, name, email, phone, role)
  select u.id, btrim(p_name), u.email, btrim(coalesce(p_phone, '')), p_role
  from auth.users u where u.id = p_user_id;

  if not found then
    raise exception 'Utilizador não encontrado.';
  end if;
end;
$$;

create function public.admin_set_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  -- Garante que sobra sempre pelo menos um administrador ativo.
  if p_user_id = auth.uid() and not p_active then
    raise exception 'Não pode desativar a sua própria conta.';
  end if;

  update public.profiles set active = p_active where user_id = p_user_id;
  if not found then
    raise exception 'Conta não encontrada.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pedidos: passam a exigir sessão
-- ---------------------------------------------------------------------------
alter table public.reservations
  add column user_id uuid references auth.users (id) on delete set null;
create index reservations_user_idx on public.reservations (user_id);

drop function public.create_reservation(uuid, integer, text, text, text, date, date, text);
drop function public.get_reservation(uuid);

create function public.create_reservation(
  p_material_id uuid,
  p_quantity    integer,
  p_start       date,
  p_end         date,
  p_notes       text
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_id      uuid;
begin
  select * into v_profile
  from public.profiles p where p.user_id = auth.uid() and p.active;

  if not found then
    raise exception 'Entre com uma conta ativa para pedir material.';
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
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Quantidade inválida.';
  end if;

  -- get_availability devolve 0 para material inexistente ou inativo.
  if p_quantity > public.get_availability(p_material_id, p_start, p_end) then
    raise exception 'Não há unidades suficientes disponíveis nessas datas.';
  end if;

  if (select count(*) from public.reservations r
      where r.user_id = v_profile.user_id and r.status = 'pending') >= 10 then
    raise exception 'Já tem 10 pedidos pendentes. Aguarde a resposta antes de fazer mais.';
  end if;

  insert into public.reservations
    (material_id, user_id, quantity, requester_name, requester_email, requester_phone,
     start_date, end_date, notes)
  values
    (p_material_id, v_profile.user_id, p_quantity, v_profile.name, v_profile.email,
     v_profile.phone, p_start, p_end, btrim(coalesce(p_notes, '')))
  returning id into v_id;

  return v_id;
end;
$$;

-- Os pedidos de quem tem a sessão iniciada.
create function public.my_reservations()
returns table (
  id            uuid,
  status        public.reservation_status,
  quantity      integer,
  start_date    date,
  end_date      date,
  notes         text,
  material_name text,
  material_code text
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.status, r.quantity, r.start_date, r.end_date, r.notes, m.name, m.code
  from public.reservations r
  join public.materials m on m.id = r.material_id
  where r.user_id = auth.uid()
    and exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.active)
  order by r.created_at desc;
$$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Cada um vê o seu perfil; o admin vê todos. Alterações só pelas funções acima.
create policy profiles_read on public.profiles
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke execute on function public.criar_admin(text, text) from public, anon, authenticated;

revoke execute on function public.admin_create_profile(uuid, text, text, text) from public, anon;
revoke execute on function public.admin_set_active(uuid, boolean) from public, anon;
revoke execute on function public.create_reservation(uuid, integer, date, date, text) from public, anon;
revoke execute on function public.my_reservations() from public, anon;

grant execute on function public.admin_create_profile(uuid, text, text, text) to authenticated;
grant execute on function public.admin_set_active(uuid, boolean) to authenticated;
grant execute on function public.create_reservation(uuid, integer, date, date, text) to authenticated;
grant execute on function public.my_reservations() to authenticated;
