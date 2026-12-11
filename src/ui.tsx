import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { Link, useLocation } from 'react-router-dom'
import { TrashIcon } from './icons'
import {
  formatDate,
  isOverdue,
  reservationDates,
  statusLabel,
  supabase,
  todayISO,
  type Material,
  type Reservation,
  type Status,
} from './lib'

export function ErrorBox({ message }: { message: string }) {
  return message ? (
    <p className="alert alert-error" role="alert">
      {message}
    </p>
  ) : null
}

export function Loading() {
  return (
    <p className="loading" role="status">
      <span className="spinner" />A carregar…
    </p>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  )
}

export function AssetTag({ code }: { code: string }) {
  return <span className="tag">{code}</span>
}

const tints = ['#d9ebe2', '#ece5d3', '#dae4f0', '#eddfe4', '#e3e9d4', '#e4e0ef']

/** Fotografia do material; sem fotografia, as iniciais numa cor da categoria. */
export function MaterialMedia({
  material,
  className = '',
  alt = '',
}: {
  material: Pick<Material, 'name' | 'category' | 'image_url'>
  className?: string
  alt?: string
}) {
  const key = material.category || material.name
  const tint = tints[[...key].reduce((sum, c) => sum + c.charCodeAt(0), 0) % tints.length]
  const initials = material.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()

  return (
    <div className={`media ${className}`} style={{ background: tint }}>
      {material.image_url ? (
        <img src={material.image_url} alt={alt} loading="lazy" />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </div>
  )
}

/**
 * Quantidade com botões − / + e número que se pode escrever, entre 1 e o máximo.
 * Com onRemove, o botão "−" passa a retirar quando só resta uma unidade.
 */
export function Stepper({
  id,
  label,
  value,
  max,
  onChange,
  onRemove,
}: {
  id?: string
  label: string
  value: number
  max: number
  onChange: (value: number) => void
  onRemove?: () => void
}) {
  // O texto à parte deixa apagar o número antes de escrever outro.
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const removes = value <= 1 && onRemove !== undefined

  return (
    <div className="stepper">
      <button
        type="button"
        aria-label={removes ? 'Retirar da reserva' : 'Menos uma unidade'}
        disabled={value <= 1 && !removes}
        onClick={() => (removes ? onRemove() : onChange(value - 1))}
      >
        {removes ? <TrashIcon size={17} /> : '−'}
      </button>
      <input
        id={id}
        aria-label={label}
        type="number"
        inputMode="numeric"
        required
        min={1}
        value={text}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          // Dentro de um formulário, Enter só confirma o número.
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (!Number.isInteger(n) || n < 1) return
          const clamped = Math.min(n, Math.max(max, 1))
          if (clamped !== n) setText(String(clamped))
          onChange(clamped)
        }}
        onBlur={() => setText(String(value))}
      />
      <button
        type="button"
        aria-label="Mais uma unidade"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  )
}

export function ItemList({
  items,
}: {
  items: { quantity: number; name: string; code: string }[]
}) {
  return (
    <ul className="item-list">
      {items.map((item) => (
        <li key={item.code}>
          <strong>{item.quantity} ×</strong> {item.name} <AssetTag code={item.code} />
        </li>
      ))}
    </ul>
  )
}

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge badge-${status}`}>{statusLabel[status]}</span>
}

const actions: Partial<Record<Status, { to: Status; label: string; danger?: boolean }[]>> = {
  pending: [
    { to: 'rejected', label: 'Recusar', danger: true },
    { to: 'approved', label: 'Aprovar' },
  ],
  approved: [
    { to: 'cancelled', label: 'Cancelar', danger: true },
    { to: 'picked_up', label: 'Registar entrega' },
  ],
  picked_up: [{ to: 'returned', label: 'Registar devolução' }],
}

const monthName = new Intl.DateTimeFormat('pt-PT', { month: 'short', timeZone: 'UTC' })
const dayMonth = (iso: string) => ({
  day: iso.slice(8, 10),
  month: monthName.format(new Date(`${iso}T00:00:00Z`)).replace('.', ''),
})

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

type Props = { reservation: Reservation; onChange: () => void }

/** Botões do estado atual. Aprovar pede as datas; devolver pede o que ficou perdido ou foi consumido. */
export function ReservationActions({ reservation: r, onChange }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [approving, setApproving] = useState(false)
  const [returning, setReturning] = useState(false)

  async function save(changes: Partial<Reservation>) {
    setBusy(true)
    setError('')
    // O filtro pelo estado evita pisar uma alteração feita por outra pessoa.
    const { data, error } = await supabase
      .from('reservations')
      .update(changes)
      .eq('id', r.id)
      .eq('status', r.status)
      .select('id')
    setBusy(false)
    if (error) setError(error.message)
    else if (!data?.length) setError('A reserva já tinha sido alterada. Atualize a página.')
    else {
      setApproving(false)
      onChange()
    }
  }

  async function giveBack(lost: Record<string, number>) {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('return_reservation', { p_id: r.id, p_lost: lost })
    setBusy(false)
    if (error) setError(error.message)
    else {
      setReturning(false)
      onChange()
    }
  }

  function choose(next: Status, label: string, danger?: boolean) {
    if (next === 'approved' || next === 'returned') {
      setError('')
      return next === 'approved' ? setApproving(true) : setReturning(true)
    }
    if (danger && !window.confirm(`${label} a reserva "${r.name}" de ${r.requester_name}?`)) return
    save({ status: next })
  }

  const available = actions[r.status]
  if (!available) return null

  return (
    <div className="actions">
      <ErrorBox message={error} />
      {approving && r.status === 'pending' ? (
        <ApproveForm
          reservation={r}
          busy={busy}
          onCancel={() => setApproving(false)}
          onConfirm={(pickup_date, return_date) =>
            save({ status: 'approved', pickup_date, return_date })
          }
        />
      ) : returning && r.status === 'picked_up' ? (
        <ReturnForm
          reservation={r}
          busy={busy}
          onCancel={() => setReturning(false)}
          onConfirm={giveBack}
        />
      ) : (
        <div className="row">
          {available.map((a) => (
            <button
              key={a.to}
              className={`btn btn-sm ${a.danger ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={() => choose(a.to, a.label, a.danger)}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ReturnForm({
  reservation: r,
  busy,
  onConfirm,
  onCancel,
}: {
  reservation: Reservation
  busy: boolean
  onConfirm: (lost: Record<string, number>) => void
  onCancel: () => void
}) {
  const [lost, setLost] = useState<Record<string, number>>({})

  return (
    <form
      className="approve"
      onSubmit={(e) => {
        e.preventDefault()
        onConfirm(lost)
      }}
    >
      <p className="muted">
        O que não volta, perdido ou consumido (por exemplo, comida), sai do inventário.
      </p>
      {r.items.map((i) => (
        <label key={i.material_id}>
          {i.material?.name ?? 'Material'} ({i.quantity} entregues)
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={i.quantity}
            placeholder="Perdidas ou consumidas: 0"
            value={lost[i.material_id] ?? ''}
            onChange={(e) =>
              setLost({
                ...lost,
                [i.material_id]: Math.min(Math.max(e.target.valueAsNumber || 0, 0), i.quantity),
              })
            }
          />
        </label>
      ))}
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          Voltar
        </button>
        <button className="btn btn-sm btn-primary" disabled={busy}>
          {busy ? 'A registar…' : 'Confirmar devolução'}
        </button>
      </div>
    </form>
  )
}

function ApproveForm({
  reservation: r,
  busy,
  onConfirm,
  onCancel,
}: {
  reservation: Reservation
  busy: boolean
  onConfirm: (pickup: string, back: string) => void
  onCancel: () => void
}) {
  const today = todayISO()
  // Partem das datas pedidas, nunca no passado.
  const firstPickup = r.start_date > today ? r.start_date : today
  const [pickup, setPickup] = useState(firstPickup)
  const [back, setBack] = useState(r.end_date > firstPickup ? r.end_date : firstPickup)

  return (
    <form
      className="approve"
      onSubmit={(e) => {
        e.preventDefault()
        onConfirm(pickup, back)
      }}
    >
      <label>
        Data de entrega
        <input
          type="date"
          required
          autoFocus
          min={today}
          value={pickup}
          onChange={(e) => {
            setPickup(e.target.value)
            if (back < e.target.value) setBack(e.target.value)
          }}
        />
      </label>
      <label>
        Data de devolução
        <input type="date" required min={pickup} value={back} onChange={(e) => setBack(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          Voltar
        </button>
        <button className="btn btn-sm btn-primary" disabled={busy}>
          {busy ? 'A aprovar…' : 'Confirmar aprovação'}
        </button>
      </div>
    </form>
  )
}

/** Resumo de uma reserva no backoffice; clicar abre todo o material. */
export function ReservationCard({ reservation: r, onChange }: Props) {
  const { pathname, search } = useLocation()
  const dates = reservationDates(r)
  const from = dayMonth(dates.from)
  const to = dayMonth(dates.to)
  const units = r.items.reduce((sum, i) => sum + i.quantity, 0)
  const names = r.items.map((i) => i.material?.name ?? 'Material')

  return (
    <article className="card reservation">
      <div
        className="dateblock"
        role="img"
        aria-label={`De ${formatDate(dates.from)} a ${formatDate(dates.to)}`}
      >
        <strong>{from.day}</strong>
        <span>{from.month}</span>
        <small>{dates.from === dates.to ? 'um dia' : `até ${to.day} ${to.month}`}</small>
      </div>

      <div className="reservation-info">
        <h3>
          <Link
            to={`/admin/reservas/${r.id}`}
            state={{ from: pathname + search }}
            className="reservation-link"
          >
            {r.name}
          </Link>
        </h3>
        <p>
          <strong>{r.requester_name}</strong>
        </p>
        <p>
          {plural(r.items.length, 'material', 'materiais')} · {plural(units, 'unidade', 'unidades')}
        </p>
        <p className="muted">
          {names.slice(0, 3).join(', ')}
          {names.length > 3 && ` e mais ${names.length - 3}`}
        </p>
        <span className="more">Ver todo o material →</span>
      </div>

      <div className="reservation-side">
        {isOverdue(r) && <span className="badge badge-overdue">Em atraso</span>}
        <StatusBadge status={r.status} />
      </div>

      <ReservationActions reservation={r} onChange={onChange} />
    </article>
  )
}

export function QrImage({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    QRCode.toDataURL(text, { width: 480, margin: 1 }).then(setSrc)
  }, [text])
  return src ? <img className="qr" src={src} alt={label} /> : <div className="qr" />
}

export async function downloadQr(text: string, filename: string) {
  const link = document.createElement('a')
  link.href = await QRCode.toDataURL(text, { width: 1024, margin: 4 })
  link.download = filename
  link.click()
}
