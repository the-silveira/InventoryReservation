-- Perdas e consumo: ao devolver uma reserva, indica-se quanto ficou perdido ou foi
-- consumido (por exemplo, comida). Essas unidades saem do inventário.
-- Correr no SQL Editor depois das migrações anteriores, uma única vez.

begin;

alter table public.reservation_items
  add column lost_quantity integer not null default 0
  check (lost_quantity >= 0 and lost_quantity <= quantity);

-- p_lost: {"<id do material>": unidades perdidas, ...}; o que faltar conta como 0.
create function public.return_reservation(p_id uuid, p_lost jsonb default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  update public.reservations set status = 'returned'
  where id = p_id and status = 'picked_up';
  if not found then
    raise exception 'A reserva já não está entregue. Atualize a página.';
  end if;

  update public.reservation_items i
  set lost_quantity = least(greatest(coalesce((p_lost ->> i.material_id::text)::integer, 0), 0), i.quantity)
  where i.reservation_id = p_id;

  update public.materials m
  set total_quantity = greatest(m.total_quantity - i.lost_quantity, 0)
  from public.reservation_items i
  where i.reservation_id = p_id and i.material_id = m.id and i.lost_quantity > 0;
end;
$$;

revoke execute on function public.return_reservation(uuid, jsonb) from public, anon;
grant execute on function public.return_reservation(uuid, jsonb) to authenticated;

commit;
