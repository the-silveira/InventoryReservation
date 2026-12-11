import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeftIcon } from '../../icons'
import {
  formatDate,
  isOverdue,
  RESERVATION_SELECT,
  supabase,
  useLoad,
  type Reservation,
} from '../../lib'
import {
  AssetTag,
  Empty,
  ErrorBox,
  Loading,
  MaterialMedia,
  plural,
  ReservationActions,
  StatusBadge,
} from '../../ui'

/** Uma reserva com todo o seu material. */
export default function ReservationDetail() {
  const { id = '' } = useParams()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/admin'
  const { data: r, error, loading, reload } = useLoad<Reservation>(
    () => supabase.from('reservations').select(RESERVATION_SELECT).eq('id', id).maybeSingle(),
    [id],
  )

  if (loading && !r) return <Loading />
  if (!r) {
    return (
      <>
        <ErrorBox message={error} />
        <Empty title="Reserva não encontrada">
          <Link to="/admin">Ver as reservas</Link>
        </Empty>
      </>
    )
  }

  const units = r.items.reduce((sum, i) => sum + i.quantity, 0)
  const items = [...r.items].sort((a, b) =>
    (a.material?.name ?? '').localeCompare(b.material?.name ?? ''),
  )

  return (
    <div className="medium">
      <Link to={from} className="back">
        <ArrowLeftIcon size={16} /> Reservas
      </Link>

      <div className="page-head">
        <h1>{r.name}</h1>
        <div className="row">
          {isOverdue(r) && <span className="badge badge-overdue">Em atraso</span>}
          <StatusBadge status={r.status} />
        </div>
      </div>

      <dl className="facts">
        <div>
          <dt>Pedido para</dt>
          <dd>
            {formatDate(r.start_date)} a {formatDate(r.end_date)}
          </dd>
        </div>
        <div>
          <dt>Data de entrega</dt>
          <dd>{r.pickup_date ? formatDate(r.pickup_date) : 'Por marcar'}</dd>
        </div>
        <div>
          <dt>Data de devolução</dt>
          <dd>{r.return_date ? formatDate(r.return_date) : 'Por marcar'}</dd>
        </div>
      </dl>

      <div className="card spaced-below">
        <strong>{r.requester_name}</strong>
        <div className="muted">
          <a href={`mailto:${r.requester_email}`}>{r.requester_email}</a>
          {r.requester_phone && (
            <>
              {' · '}
              <a href={`tel:${r.requester_phone}`} className="nowrap">
                {r.requester_phone}
              </a>
            </>
          )}
        </div>
        {r.notes && <p className="notes">“{r.notes}”</p>}
      </div>

      <h2>
        {plural(items.length, 'material', 'materiais')} · {plural(units, 'unidade', 'unidades')}
      </h2>
      <ul className="card draft-list detail-items">
        {items.map(({ material_id, quantity, lost_quantity, material }) => (
          <li key={material_id} className="draft-row">
            <MaterialMedia
              material={material ?? { name: 'Material', category: '', image_url: null }}
            />
            <div className="draft-info">
              {material ? (
                <Link to={`/material/${material.code}`}>
                  <strong>{material.name}</strong>
                </Link>
              ) : (
                <strong>Material</strong>
              )}
              {material && <AssetTag code={material.code} />}
              {material?.location && <span className="muted">Local: {material.location}</span>}
              {lost_quantity > 0 && <span className="short">Perdido ou consumido: {lost_quantity}</span>}
            </div>
            <span className="quantity">{quantity} ×</span>
          </li>
        ))}
      </ul>

      <ReservationActions reservation={r} onChange={reload} />
    </div>
  )
}
