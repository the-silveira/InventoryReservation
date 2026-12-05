import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth'
import { ArrowLeftIcon } from '../icons'
import {
  supabase,
  todayISO,
  useLoad,
  type Material,
  type Profile,
  type Reservation,
} from '../lib'
import { AssetTag, Empty, ErrorBox, Loading, MaterialMedia, ReservationCard } from '../ui'

export default function MaterialPage() {
  const { code = '' } = useParams()
  const { isAdmin } = useAuth()
  const { data: material, error, loading } = useLoad<Material>(
    () => supabase.from('materials').select('*').eq('code', code).maybeSingle(),
    [code, isAdmin],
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
      <Link to="/" className="back">
        <ArrowLeftIcon size={16} /> Catálogo
      </Link>

      {/* No topo: quem lê o QR para entregar ou receber vê logo os botões. */}
      {isAdmin && <OpenReservations materialId={material.id} />}

      <div className="split">
        <section className="detail">
          <MaterialMedia material={material} className="media-large" alt={material.name} />
          <AssetTag code={material.code} />
          <h1>{material.name}</h1>
          {material.description && <p className="notes">{material.description}</p>}
          <dl className="facts">
            {material.category && (
              <div>
                <dt>Categoria</dt>
                <dd>{material.category}</dd>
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

/** O formulário só aparece a quem tem sessão e conta ativa. */
function Booking({ material }: { material: Material }) {
  const { loading, session, profile, isActive } = useAuth()
  const { pathname } = useLocation()

  if (loading) return <Loading />
  if (!session) {
    return (
      <div className="card form booking">
        <h2>Pedir reserva</h2>
        <p>Entre com a sua conta para ver a disponibilidade e pedir este material.</p>
        <Link to="/entrar" state={{ from: pathname }} className="btn btn-primary btn-block">
          Entrar
        </Link>
        <p className="muted">As contas são criadas pelo administrador.</p>
      </div>
    )
  }
  if (!profile || !isActive) {
    return <p className="alert">A sua conta não está ativa. Fale com o administrador.</p>
  }
  return <ReservationForm key={material.id} material={material} profile={profile} />
}

function ReservationForm({ material, profile }: { material: Material; profile: Profile }) {
  const navigate = useNavigate()
  const today = todayISO()
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')
  const [available, setAvailable] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    setAvailable(null)
    if (!start || !end || end < start) return
    supabase
      .rpc('get_availability', { p_material_id: material.id, p_start: start, p_end: end })
      .then(({ data, error }) => {
        if (!alive) return
        setError(error?.message ?? '')
        setAvailable(error ? null : (data as number))
      })
    return () => {
      alive = false
    }
  }, [material.id, start, end])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.rpc('create_reservation', {
      p_material_id: material.id,
      p_quantity: quantity,
      p_start: start,
      p_end: end,
      p_notes: notes,
    })
    setBusy(false)
    if (error) setError(error.message)
    else navigate('/pedidos', { state: { created: data } })
  }

  return (
    <form className="card form booking" onSubmit={submit}>
      <h2>Pedir reserva</h2>
      <div className="fields">
        <label>
          De
          <input
            type="date"
            required
            min={today}
            value={start}
            onChange={(e) => {
              setStart(e.target.value)
              if (end < e.target.value) setEnd(e.target.value)
            }}
          />
        </label>
        <label>
          Até
          <input
            type="date"
            required
            min={start}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>

      <div className={available === 0 ? 'availability is-empty' : 'availability'} aria-live="polite">
        {available === null
          ? 'A ver a disponibilidade…'
          : available === 0
            ? 'Sem unidades disponíveis nestas datas.'
            : `${available} de ${material.total_quantity} disponíveis nestas datas`}
        {available !== null && <Meter available={available} total={material.total_quantity} />}
      </div>

      {/* Sem <label> à volta: o clique no texto acionaria o botão "−". */}
      <div className="field">
        <label htmlFor="quantity">Quantidade</label>
        <div className="stepper">
          <button
            type="button"
            aria-label="Menos uma unidade"
            disabled={quantity <= 1}
            onClick={() => setQuantity(quantity - 1)}
          >
            −
          </button>
          <input
            id="quantity"
            type="number"
            required
            min={1}
            max={available || 1}
            value={quantity || ''}
            onChange={(e) => setQuantity(Number(e.target.value))}
          />
          <button
            type="button"
            aria-label="Mais uma unidade"
            disabled={quantity >= (available ?? 0)}
            onClick={() => setQuantity(quantity + 1)}
          >
            +
          </button>
        </div>
      </div>

      <hr className="divider" />

      <p className="muted">
        Pedido em nome de <strong>{profile.name}</strong> ({profile.email})
      </p>
      <label>
        <span>
          Observações <span className="hint">(opcional)</span>
        </span>
        <textarea
          rows={3}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>

      <ErrorBox message={error} />
      <button className="btn btn-primary btn-block" disabled={busy || !available}>
        {busy ? 'A enviar…' : 'Enviar pedido'}
      </button>
    </form>
  )
}

/** Visível só para administradores: útil depois de ler o QR do material. */
function OpenReservations({ materialId }: { materialId: string }) {
  const { data, error, reload } = useLoad<Reservation[]>(
    () =>
      supabase
        .from('reservations')
        .select('*, material:materials(name, code)')
        .eq('material_id', materialId)
        .in('status', ['pending', 'approved', 'picked_up'])
        .order('start_date'),
    [materialId],
  )

  return (
    <section className="admin-section">
      <h2>Reservas em aberto deste material</h2>
      <ErrorBox message={error} />
      {data?.length === 0 && <p className="muted">Nenhuma.</p>}
      <div className="list">
        {data?.map((r) => <ReservationCard key={r.id} reservation={r} onChange={reload} />)}
      </div>
    </section>
  )
}
