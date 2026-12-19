-- Garrafeira: material do grupo "Garrafeira" só é visto e pedido por quem tem
-- permissão (e pelos administradores). Também cria o grupo "Material de acampamento".
-- Correr no SQL Editor depois das migrações anteriores, uma única vez.

begin;

alter table public.profiles add column garrafeira boolean not null default false;

insert into public.categories (name)
select v.name
from (values ('Garrafeira'), ('Material de acampamento')) as v (name)
where not exists (
  select 1 from public.categories c
  where c.parent_id is null and lower(c.name) = lower(v.name)
);

create function public.has_garrafeira()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.active and (p.garrafeira or p.role = 'admin')
  );
$$;

-- A regra depende do nome do grupo: o grupo Garrafeira não pode mudar de nome nem de sítio.
create function public.lock_garrafeira()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.parent_id is null and lower(old.name) = 'garrafeira'
     and (new.name <> old.name or new.parent_id is not null) then
    raise exception 'O grupo Garrafeira não pode mudar de nome nem ir para dentro de outro.';
  end if;
  return new;
end;
$$;

create trigger categories_lock_garrafeira
  before update of name, parent_id on public.categories
  for each row execute function public.lock_garrafeira();

-- ---------------------------------------------------------------------------
-- Quem não tem permissão não vê, não consulta disponibilidade nem pede
-- ---------------------------------------------------------------------------
drop policy materials_read on public.materials;
create policy materials_read on public.materials
  for select to anon, authenticated
  using ((active and (lower(category_group) <> 'garrafeira' or public.has_garrafeira())) or public.is_admin());

create or replace function public.get_availability(p_material_id uuid, p_start date, p_end date)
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
  from public.materials m
  where m.id = p_material_id and m.active
    and (lower(m.category_group) <> 'garrafeira' or public.has_garrafeira());

  if not found then
    return 0;
  end if;

  return greatest(v_total - public.reserved_peak(p_material_id, p_start, p_end), 0);
end;
$$;

-- Apanha qualquer caminho por onde se juntem itens a uma reserva.
create function public.check_garrafeira_item()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_garrafeira() and exists (
    select 1 from public.materials m
    where m.id = new.material_id and lower(m.category_group) = 'garrafeira'
  ) then
    raise exception 'Um dos materiais já não está disponível.';
  end if;
  return new;
end;
$$;

create trigger reservation_items_garrafeira
  before insert or update of material_id on public.reservation_items
  for each row execute function public.check_garrafeira_item();

create function public.admin_set_garrafeira(p_user_id uuid, p_garrafeira boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.profiles set garrafeira = p_garrafeira where user_id = p_user_id;
  if not found then
    raise exception 'Conta não encontrada.';
  end if;
end;
$$;

revoke execute on function public.lock_garrafeira(), public.check_garrafeira_item()
  from public, anon, authenticated;
revoke execute on function public.admin_set_garrafeira(uuid, boolean) from public, anon;
grant execute on function public.admin_set_garrafeira(uuid, boolean) to authenticated;
grant execute on function public.has_garrafeira() to anon, authenticated;

commit;
