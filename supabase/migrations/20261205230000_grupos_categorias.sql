-- Grupos de categorias, em dois níveis: grupo › categoria.
-- Correr no SQL Editor depois de 20261205220000_categorias_locais.sql, uma única vez.

begin;

alter table public.categories
  add column parent_id uuid references public.categories (id) on delete restrict,
  add constraint categories_parent_check check (parent_id <> id);

-- O mesmo nome pode repetir-se em grupos diferentes.
drop index public.categories_name_idx;
create unique index categories_sibling_idx
  on public.categories (parent_id, lower(name)) nulls not distinct;

insert into public.categories (name)
select v.name
from (values
  ('Material de cozinha'), ('Comida'), ('Material de oficina'), ('Material de jogos')
) as v (name)
where not exists (
  select 1 from public.categories c
  where c.parent_id is null and lower(c.name) = lower(v.name)
);

-- "Talheres", se já existir, passa para a cozinha.
update public.categories c
set parent_id = g.id
from public.categories g
where lower(c.name) = 'talheres' and c.parent_id is null
  and g.parent_id is null and lower(g.name) = 'material de cozinha';

-- ---------------------------------------------------------------------------
-- Só dois níveis
-- ---------------------------------------------------------------------------
create function public.check_category()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.parent_id is not null then
    -- Duas mudanças em simultâneo não podem criar um terceiro nível.
    perform pg_advisory_xact_lock(hashtext('public.categories'));
    if exists (select 1 from public.categories c
               where c.id = new.parent_id and c.parent_id is not null) then
      raise exception 'Só há dois níveis: escolha um grupo, não uma categoria.';
    end if;
    if exists (select 1 from public.categories c where c.parent_id = new.id) then
      raise exception 'Um grupo com categorias não pode ir para dentro de outro.';
    end if;
  end if;
  return new;
end;
$$;

create trigger categories_check
  before insert or update of parent_id on public.categories
  for each row execute function public.check_category();

-- ---------------------------------------------------------------------------
-- Cada material guarda o grupo e a categoria, preenchidos sozinhos
-- ---------------------------------------------------------------------------
alter table public.materials add column category_group text not null default '';

create or replace function public.set_material_labels()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name  text;
  v_group text;
begin
  select c.name, g.name into v_name, v_group
  from public.categories c
  left join public.categories g on g.id = c.parent_id
  where c.id = new.category_id;

  -- Material posto diretamente num grupo fica sem categoria dentro dele.
  new.category_group := coalesce(v_group, v_name, '');
  new.category := case when v_group is null then '' else v_name end;
  new.location := coalesce(public.location_path(new.location_id), '');
  return new;
end;
$$;

-- Mudar um grupo também muda o material das suas categorias.
create or replace function public.refresh_category_materials()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.materials m set category_id = m.category_id
  where m.category_id in (
    select c.id from public.categories c where c.id = new.id or c.parent_id = new.id
  );
  return null;
end;
$$;

drop trigger categories_rename on public.categories;
create trigger categories_change
  after update of name, parent_id on public.categories
  for each row execute function public.refresh_category_materials();

update public.materials set category_id = category_id;

revoke execute on function public.check_category() from public, anon, authenticated;

commit;
