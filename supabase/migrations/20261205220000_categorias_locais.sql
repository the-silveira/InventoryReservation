-- Categorias e locais guardados; um local pode ter outros lá dentro.
-- Correr no SQL Editor depois das quatro migrações anteriores, uma única vez.

begin;

create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (name = btrim(name) and length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index categories_name_idx on public.categories (lower(name));

create table public.locations (
  id         uuid primary key default gen_random_uuid(),
  parent_id  uuid references public.locations (id) on delete restrict,
  name       text not null
             check (name = btrim(name) and length(name) between 1 and 80
                    and position('›' in name) = 0),
  created_at timestamptz not null default now(),
  check (parent_id <> id)
);
-- Não há dois locais com o mesmo nome no mesmo sítio.
create unique index locations_sibling_idx
  on public.locations (parent_id, lower(name)) nulls not distinct;

alter table public.materials
  add column category_id uuid references public.categories (id) on delete restrict,
  add column location_id uuid references public.locations (id) on delete restrict;
create index materials_category_idx on public.materials (category_id);
create index materials_location_idx on public.materials (location_id);

-- ---------------------------------------------------------------------------
-- O que já estava escrito à mão passa para as listas
-- ---------------------------------------------------------------------------
insert into public.categories (name)
select distinct on (lower(v.name)) v.name
from (select btrim(left(btrim(category), 80)) as name from public.materials) v
where v.name <> ''
order by lower(v.name), v.name;

insert into public.locations (name)
select distinct on (lower(v.name)) v.name
from (select btrim(left(btrim(replace(location, '›', '>')), 80)) as name from public.materials) v
where v.name <> ''
order by lower(v.name), v.name;

update public.materials m
set category_id = c.id
from public.categories c
where lower(btrim(left(btrim(m.category), 80))) = lower(c.name);

update public.materials m
set location_id = l.id
from public.locations l
where lower(btrim(left(btrim(replace(m.location, '›', '>')), 80))) = lower(l.name);

-- ---------------------------------------------------------------------------
-- materials.category e materials.location passam a ser preenchidos sozinhos
-- ---------------------------------------------------------------------------
-- "Armazém › Estante 2 › Prateleira B"
create function public.location_path(p_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  with recursive up as (
    select l.parent_id, l.name, 1 as depth
    from public.locations l where l.id = p_id
    union all
    select l.parent_id, l.name, up.depth + 1
    from public.locations l join up on l.id = up.parent_id
  )
  select string_agg(up.name, ' › ' order by up.depth desc) from up;
$$;

create function public.set_material_labels()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.category := coalesce((select c.name from public.categories c where c.id = new.category_id), '');
  new.location := coalesce(public.location_path(new.location_id), '');
  return new;
end;
$$;

create trigger materials_labels
  before insert or update on public.materials
  for each row execute function public.set_material_labels();

-- Preenche já os materiais existentes.
update public.materials set category_id = category_id;

create function public.check_location()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.parent_id is not null then
    -- Duas mudanças em simultâneo não podem criar um ciclo.
    perform pg_advisory_xact_lock(hashtext('public.locations'));
    if exists (
      with recursive up as (
        select l.id, l.parent_id from public.locations l where l.id = new.parent_id
        union
        select l.id, l.parent_id from public.locations l join up on l.id = up.parent_id
      )
      select 1 from up where up.id = new.id
    ) then
      raise exception 'Um local não pode ficar dentro de si próprio.';
    end if;
  end if;
  return new;
end;
$$;

create trigger locations_check
  before update of parent_id on public.locations
  for each row execute function public.check_location();

create function public.refresh_category_materials()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.materials m set category_id = m.category_id where m.category_id = new.id;
  return null;
end;
$$;

create trigger categories_rename
  after update of name on public.categories
  for each row execute function public.refresh_category_materials();

-- Mudar ou mover um local altera o caminho de tudo o que está lá dentro.
create function public.refresh_location_materials()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  with recursive down as (
    select new.id as id
    union all
    select l.id from public.locations l join down on l.parent_id = down.id
  )
  update public.materials m set location_id = m.location_id
  where m.location_id in (select down.id from down);
  return null;
end;
$$;

create trigger locations_change
  after update of name, parent_id on public.locations
  for each row execute function public.refresh_location_materials();

-- ---------------------------------------------------------------------------
-- Permissões: só o administrador vê e altera as listas
-- ---------------------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.locations enable row level security;

revoke all on public.categories, public.locations from anon, authenticated;
grant select, insert, update, delete on public.categories, public.locations to authenticated;

create policy categories_admin on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy locations_admin on public.locations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke execute on function
  public.location_path(uuid),
  public.set_material_labels(),
  public.check_location(),
  public.refresh_category_materials(),
  public.refresh_location_materials()
from public, anon, authenticated;

commit;
