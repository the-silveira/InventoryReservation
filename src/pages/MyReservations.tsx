import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import { PlusIcon, RefreshIcon } from '../icons'
import { formatDate, supabase, useLoad, type Status } from '../lib'
import { Empty, ErrorBox, ItemList, Loading, StatusBadge } from '../ui'

type Row = {
  id: string
  name: string
  status: Status
  start_date: string
  end_date: string
  pickup_date: string | null
  return_date: string | null
  notes: string
  items: { quantity: number; name: string; code: string }[]
}

const explanation: Record<Status, string> = {
  pending: 'O pedido aguarda aprovação.',
  approved: 'Aprovada. O material é entregue na data marcada.',
  picked_up: 'O material está consigo. Devolva-o até à data de devolução.',
  returned: 'Material devolvido. Obrigado!',
  rejected: 'O pedido não foi aceite.',
  cancelled: 'A reserva foi cancelada.',
}

const steps = ['Pedido', 'Aprovação', 'Entrega', 'Devolução']
/** Quantos passos já estão concluídos em cada estado. */
const progress: Partial<Record<Status, number>> = {
  pending: 1,
  approved: 2,
  picked_up: 3,
  returned: 4,
}

export default function MyReservations() {
  const { loading, session } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/entrar" state={{ from: '/pedidos' }} replace />
  return <List />
}

function List() {
  const created = (useLocation().state as { created?: string } | null)?.created
  const { data, error, loading, reload } = useLoad<Row[]>(
    () => supabase.rpc('my_reservations'),
    [],
  )

  return (
    <div className="medium">
      <div className="page-head">
        <h1>Os meus pedidos</h1>
        <div className="row">
          <button className="btn btn-sm" onClick={reload}>
            <RefreshIcon size={16} /> Atualizar
          </button>
          <Link to="/reserva" className="btn btn-sm btn-primary">
            <PlusIcon size={14} /> Nova reserva
          </Link>
        </div>
      </div>
      {created && (
        <div className="alerts">
          <p className="alert alert-ok" role="status">
            Pedido enviado. Pode acompanhar o estado nesta página.
          </p>
        </div>
      )}
      <ErrorBox message={error} />
      {loading && !data && <Loading />}
      {!loading && !error && data?.length === 0 && (
        <Empty title="Ainda não fez pedidos">
          <Link to="/">Ver o catálogo</Link>
        </Empty>
      )}
      <div className="list">
        {data?.map((r) => (
          <article key={r.id} className={r.id === created ? 'card request is-new' : 'card request'}>
            <div className="request-head">
              <h2>{r.name}</h2>
              <StatusBadge status={r.status} />
            </div>
            <span className="muted">
              Pedido para {formatDate(r.start_date)} a {formatDate(r.end_date)}
            </span>
            {r.pickup_date && r.return_date && ['approved', 'picked_up', 'returned'].includes(r.status) && (
              <dl className="facts">
                <div>
                  <dt>Entrega</dt>
                  <dd>{formatDate(r.pickup_date)}</dd>
                </div>
                <div>
                  <dt>Devolução</dt>
                  <dd>{formatDate(r.return_date)}</dd>
                </div>
              </dl>
            )}
            <ItemList items={r.items} />
            {progress[r.status] !== undefined && r.status !== 'returned' && (
              <Timeline done={progress[r.status]!} />
            )}
            <p className="muted">{explanation[r.status]}</p>
          </article>
        ))}
      </div>
    </div>
  )
}

function Timeline({ done }: { done: number }) {
  return (
    <ol className="timeline">
      {steps.map((step, i) => (
        <li
          key={step}
          className={i < done ? 'done' : i === done ? 'current' : ''}
          aria-current={i === done ? 'step' : undefined}
        >
          {step}
        </li>
      ))}
    </ol>
  )
}
