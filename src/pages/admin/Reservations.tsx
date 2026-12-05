import { useSearchParams } from 'react-router-dom'
import { RefreshIcon } from '../../icons'
import {
  RESERVATION_SELECT,
  supabase,
  useLoad,
  type Reservation,
  type Status,
} from '../../lib'
import { Empty, ErrorBox, Loading, ReservationCard } from '../../ui'

const filters: { label: string; statuses: Status[]; count?: boolean }[] = [
  { label: 'Pendentes', statuses: ['pending'], count: true },
  { label: 'Aprovadas', statuses: ['approved'], count: true },
  { label: 'Entregues', statuses: ['picked_up'], count: true },
  { label: 'Histórico', statuses: ['returned', 'rejected', 'cancelled'] },
]

export default function Reservations() {
  // No endereço, para se voltar à mesma lista depois de abrir uma reserva.
  const [params, setParams] = useSearchParams()
  const selected = filters[Number(params.get('lista'))] ? Number(params.get('lista')) : 0
  const history = selected === 3
  const list = useLoad<Reservation[]>(
    () =>
      supabase
        .from('reservations')
        .select(RESERVATION_SELECT)
        .in('status', filters[selected].statuses)
        .order('start_date', { ascending: !history })
        .limit(200),
    [selected],
  )
  const open = useLoad<{ status: Status }[]>(
    () =>
      supabase
        .from('reservations')
        .select('status')
        .in('status', ['pending', 'approved', 'picked_up']),
    [],
  )
  // Enquanto o novo separador carrega, não mostrar a lista do anterior.
  const rows = (list.data ?? []).filter((r) => filters[selected].statuses.includes(r.status))

  function refresh() {
    list.reload()
    open.reload()
  }

  return (
    <>
      <div className="page-head">
        <h1>Reservas</h1>
        <button className="btn btn-sm" onClick={refresh}>
          <RefreshIcon size={16} /> Atualizar
        </button>
      </div>
      <div className="chips">
        {filters.map((f, i) => {
          const n = open.data?.filter((r) => f.statuses.includes(r.status)).length ?? 0
          return (
            <button
              key={f.label}
              className="chip"
              aria-pressed={i === selected}
              onClick={() => setParams({ lista: String(i) }, { replace: true })}
            >
              {f.label}
              {f.count && n > 0 && <span className="count">{n}</span>}
            </button>
          )
        })}
      </div>
      <ErrorBox message={list.error} />
      {list.loading && rows.length === 0 && <Loading />}
      {!list.loading && !list.error && rows.length === 0 && (
        <Empty title="Sem reservas">Não há nada nesta lista.</Empty>
      )}
      <div className="list">
        {rows.map((r) => (
          <ReservationCard key={r.id} reservation={r} onChange={refresh} />
        ))}
      </div>
    </>
  )
}
