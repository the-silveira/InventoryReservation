import { Fragment, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { useDraft } from '../draft'
import { ArrowLeftIcon, PlusIcon } from '../icons'
import {
  ALL_TABS,
  supabase,
  tabOf,
  todayISO,
  useAvailability,
  useLoad,
  type Material,
  type Profile,
} from '../lib'
import { AssetTag, ErrorBox, Loading, MaterialMedia, Stepper } from '../ui'

const tabIndex = (slug: string) => {
  const i = ALL_TABS.findIndex((t) => t.slug === slug)
  return i < 0 ? ALL_TABS.length : i
}

export default function NewReservation() {
  const { loading, session, profile, isActive } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/entrar" state={{ from: '/reserva' }} replace />
  if (!profile || !isActive) {
    return <p className="alert">A sua conta não está ativa. Fale com o administrador.</p>
  }
  return <Form profile={profile} />
}

function Form({ profile }: { profile: Profile }) {
  const navigate = useNavigate()
  const { draft, update, setQuantity, clear } = useDraft()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const today = todayISO()
  const ids = Object.keys(draft.items)

  const materials = useLoad<Material[]>(
    async () =>
      ids.length
        ? supabase.from('materials').select('*').in('id', ids)
        : { data: [], error: null },
    [ids.join()],
  )
  const availability = useAvailability(ids, draft.start, draft.end)

  const rows = ids
    .map((id) => ({
      id,
      quantity: draft.items[id],
      material: materials.data?.find((m) => m.id === id && m.active),
      available: availability.data?.[id],
    }))
    .map((r) => ({ ...r, tab: r.material ? tabOf(r.material) : '' }))
    // Agrupado pela ordem das abas; o que já não existe fica no fim.
    .sort(
      (a, b) =>
        tabIndex(a.tab) - tabIndex(b.tab) ||
        (a.material?.name ?? '').localeCompare(b.material?.name ?? ''),
    )

  const ready =
    ids.length > 0 &&
    availability.data !== null &&
    !materials.loading &&
    rows.every((r) => r.material && r.available !== undefined && r.quantity <= r.available)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.rpc('create_reservation', {
      p_name: draft.name,
      p_start: draft.start,
      p_end: draft.end,
      p_notes: draft.notes,
      p_items: ids.map((id) => ({ material_id: id, quantity: draft.items[id] })),
    })
    setBusy(false)
    if (error) return setError(error.message)
    clear()
    navigate('/pedidos', { state: { created: data } })
  }

  return (
    <div className="medium">
      <Link to="/" className="back">
        <ArrowLeftIcon size={16} /> Catálogo
      </Link>
      <h1>Nova reserva</h1>

      <form className="list" onSubmit={submit}>
        <div className="card form">
          <label>
            Nome da reserva
            <input
              required
              minLength={2}
              maxLength={120}
              placeholder="Ex.: Workshop de fotografia"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <div className="fields">
            <label>
              Data de início
              <input
                type="date"
                required
                min={today}
                value={draft.start}
                onChange={(e) => {
                  const start = e.target.value
                  update({ start, end: draft.end < start ? start : draft.end })
                }}
              />
            </label>
            <label>
              Data de fim
              <input
                type="date"
                required
                min={draft.start || today}
                value={draft.end}
                onChange={(e) => update({ end: e.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="card form">
          <h2>Material ({ids.length})</h2>
          {ids.length === 0 && <p className="muted">Ainda não juntou material a esta reserva.</p>}
          {ids.length > 0 && (!draft.start || !draft.end) && (
            <p className="muted">Escolha as datas para ver o que está disponível.</p>
          )}
          <ErrorBox message={materials.error || availability.error} />
          {materials.loading && !materials.data && <Loading />}

          <ul className="draft-list">
            {materials.data &&
              rows.map(({ id, quantity, material, available, tab }, i) => (
                <Fragment key={id}>
                  {tab && tab !== rows[i - 1]?.tab && (
                    <li className="draft-group">
                      {ALL_TABS.find((t) => t.slug === tab)?.label}
                      <span className="muted"> · {rows.filter((r) => r.tab === tab).length}</span>
                    </li>
                  )}
                  <li className="draft-row">
                    {material ? (
                      <>
                        <MaterialMedia material={material} />
                        <div className="draft-info">
                          <strong>{material.name}</strong>
                          <AssetTag code={material.code} />
                          {available !== undefined && (
                            <span className={quantity > available ? 'short' : 'muted'}>
                              {available === 0
                                ? 'Sem unidades nestas datas'
                                : quantity > available
                                  ? `Só há ${available} nestas datas`
                                  : `${available} disponíveis nestas datas`}
                            </span>
                          )}
                        </div>
                        <Stepper
                          label={`Unidades de ${material.name}`}
                          value={quantity}
                          max={available || material.total_quantity}
                          onChange={(n) => setQuantity(id, n)}
                        />
                      </>
                    ) : (
                      <div className="draft-info short">
                        {materials.loading
                          ? 'A carregar…'
                          : 'Este material já não está disponível. Retire-o para continuar.'}
                      </div>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setQuantity(id, 0)}
                    >
                      Retirar
                    </button>
                  </li>
                </Fragment>
              ))}
          </ul>

          <Link to="/" className="btn">
            <PlusIcon /> Adicionar material
          </Link>
        </div>

        <div className="card form">
          <label>
            <span>
              Observações <span className="hint">(opcional)</span>
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={draft.notes}
              onChange={(e) => update({ notes: e.target.value })}
            />
          </label>
          <p className="muted">
            Pedido em nome de <strong>{profile.name}</strong> ({profile.email})
          </p>
          <ErrorBox message={error} />
          <button className="btn btn-primary btn-block" disabled={busy || !ready}>
            {busy ? 'A enviar…' : 'Enviar pedido'}
          </button>
          {(ids.length > 0 || draft.name) && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => window.confirm('Limpar esta reserva?') && clear()}
            >
              Limpar reserva
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
