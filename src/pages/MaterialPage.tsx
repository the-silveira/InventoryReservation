import { Link, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../auth'
import { useDraft } from '../draft'
import { ArrowLeftIcon } from '../icons'
import {
  categoryLabel,
  formatDate,
  GARRAFEIRA_TAB,
  RESERVATION_SELECT,
  supabase,
  tabOf,
  useAvailability,
  useLoad,
  type Material,
  type Reservation,
} from '../lib'
import {
  AssetTag,
  Empty,
  ErrorBox,
  Loading,
  MaterialMedia,
  ReservationCard,
  Stepper,
} from '../ui'

export default function MaterialPage() {
  const { code = '' } = useParams()
  const { isAdmin, hasGarrafeira } = useAuth()
  const { data: material, error, loading } = useLoad<Material>(
    () => supabase.from('materials').select('*').eq('code', code).maybeSingle(),
    [code, isAdmin, hasGarrafeira],
  )

  if (loading && !material) return <Loading />
  if (error) return <ErrorBox message={error} />
  if (!material) {
    return (
      <Empty title="Material não encontrado">
        <Link to="/">Ver o catálogo</Link>
      </Empty>
    )
  }

  return (
    <>
      {tabOf(material) === GARRAFEIRA_TAB.slug ? (
        <Link to="/garrafeira" className="back">
          <ArrowLeftIcon size={16} /> Garrafeira
        </Link>
      ) : (
        <Link to={`/?aba=${tabOf(material)}`} className="back">
          <ArrowLeftIcon size={16} /> Catálogo
        </Link>
      )}

      {/* No topo: quem lê o QR para entregar ou receber vê logo os botões. */}
      {isAdmin && <OpenReservations materialId={material.id} />}

      <div className="split">
        <section className="detail">
          <MaterialMedia material={material} className="media-large" alt={material.name} />
          <AssetTag code={material.code} />
          <h1>{material.name}</h1>
          {material.description && <p className="notes">{material.description}</p>}
          <dl className="facts">
            {material.category_group && (
              <div>
                <dt>Categoria</dt>
                <dd>{categoryLabel(material)}</dd>
              </div>
            )}
            {material.location && (
              <div>
                <dt>Local</dt>
                <dd>{material.location}</dd>
              </div>
            )}
            <div>
              <dt>No inventário</dt>
              <dd>
                {material.total_quantity}{' '}
                {material.total_quantity === 1 ? 'unidade' : 'unidades'}
              </dd>
            </div>
          </dl>
          {isAdmin && (
            <Link to={`/admin/material/${material.id}`} className="btn btn-sm">
              Editar material
            </Link>
          )}
        </section>

        {material.active ? (
          <Booking material={material} />
        ) : (
          <p className="alert">Este material não está disponível para reserva.</p>
        )}
      </div>
    </>
  )
}

function Meter({ available, total }: { available: number; total: number }) {
  // Um segmento por unidade; com muitas unidades, uma barra contínua.
  return total <= 20 ? (
    <div className="meter" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < available ? 'on' : ''} />
      ))}
    </div>
  ) : (
    <div className="meter meter-bar" aria-hidden="true">
      <span>
        <i style={{ width: `${(available / total) * 100}%` }} />
      </span>
    </div>
  )
}

/** Só quem tem sessão e conta ativa pode juntar material a uma reserva. */
function Booking({ material }: { material: Material }) {
  const { loading, session, isActive } = useAuth()
  const { pathname } = useLocation()

  if (loading) return <Loading />
  if (!session) {
    return (
      <div className="card form booking">
        <h2>Reservar</h2>
        <p>Entre com a sua conta para juntar este material a uma reserva.</p>
        <Link to="/entrar" state={{ from: pathname }} className="btn btn-primary btn-block">
          Entrar
        </Link>
        <p className="muted">As contas são criadas pelo administrador.</p>
      </div>
    )
  }
  if (!isActive) {
    return <p className="alert">A sua conta não está ativa. Fale com o administrador.</p>
  }
  return <AddToReservation material={material} />
}

function AddToReservation({ material }: { material: Material }) {
  const { draft, count, setQuantity } = useDraft()
  const inDraft = draft.items[material.id] ?? 0
  // Só há datas depois de escolhidas na página da reserva.
  const available = useAvailability([material.id], draft.start, draft.end).data?.[material.id]

  return (
    <div className="card form booking">
      <h2>Reservar</h2>
      {available === undefined ? (
        <p className="muted">
          Junte o material que precisa; o nome e as datas escolhem-se na reserva.
        </p>
      ) : (
        <div className={available === 0 ? 'availability is-empty' : 'availability'}>
          {available} de {material.total_quantity} disponíveis de {formatDate(draft.start)} a{' '}
          {formatDate(draft.end)}
          <Meter available={available} total={material.total_quantity} />
        </div>
      )}

      {inDraft ? (
        <>
          {/* Sem <label> à volta: o clique no texto acionaria o botão "−". */}
          <div className="field">
            <label htmlFor="quantity">Unidades na reserva</label>
            <Stepper
              id="quantity"
              label="Unidades na reserva"
              value={inDraft}
              max={material.total_quantity}
              onChange={(n) => setQuantity(material.id, n)}
            />
          </div>
          <Link to="/reserva" className="btn btn-primary btn-block">
            Ver reserva ({count})
          </Link>
          <Link to="/" className="btn">
            Juntar mais material
          </Link>
          <button className="btn btn-sm btn-danger" onClick={() => setQuantity(material.id, 0)}>
            Retirar da reserva
          </button>
        </>
      ) : (
        <button
          className="btn btn-primary btn-block"
          disabled={material.total_quantity < 1}
          onClick={() => setQuantity(material.id, 1)}
        >
          Adicionar à reserva
        </button>
      )}
    </div>
  )
}

/** Visível só para administradores: útil depois de ler o QR do material. */
function OpenReservations({ materialId }: { materialId: string }) {
  const { data, error, reload } = useLoad<Reservation[]>(
    () =>
      supabase
        .from('reservations')
        .select(RESERVATION_SELECT)
        .in('status', ['pending', 'approved', 'picked_up'])
        .order('start_date'),
    [materialId],
  )
  const rows = data?.filter((r) => r.items.some((i) => i.material_id === materialId))

  return (
    <section className="admin-section">
      <h2>Reservas em aberto com este material</h2>
      <ErrorBox message={error} />
      {rows?.length === 0 && <p className="muted">Nenhuma.</p>}
      <div className="list">
        {rows?.map((r) => <ReservationCard key={r.id} reservation={r} onChange={reload} />)}
      </div>
    </section>
  )
}
