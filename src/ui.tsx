import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import {
  formatDate,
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

/** Botões − / + à volta de um número, nunca abaixo de 1. */
export function Stepper({
  id,
  label,
  value,
  max,
  onChange,
}: {
  id?: string
  label: string
  value: number
  max: number
  onChange: (value: number) => void
}) {
  // O texto à parte deixa apagar o número antes de escrever outro.
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])

  return (
    <div className="stepper">
      <button
        type="button"
        aria-label="Menos uma unidade"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <input
        id={id}
        aria-label={label}
        type="number"
        required
        min={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (Number.isInteger(n) && n >= 1) onChange(n)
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

/** Uma reserva no backoffice, com os botões do estado atual. */
export function ReservationCard({
  reservation: r,
  onChange,
}: {
  reservation: Reservation
  onChange: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const overdue = r.status === 'picked_up' && r.end_date < todayISO()
  const from = dayMonth(r.start_date)
  const to = dayMonth(r.end_date)

  async function move(next: Status, label: string, danger?: boolean) {
    if (danger && !window.confirm(`${label} a reserva "${r.name}" de ${r.requester_name}?`)) return
    setBusy(true)
    setError('')
    // O filtro pelo estado evita pisar uma alteração feita por outra pessoa.
    const { data, error } = await supabase
      .from('reservations')
      .update({ status: next })
      .eq('id', r.id)
      .eq('status', r.status)
      .select('id')
    setBusy(false)
    if (error) setError(error.message)
    else if (!data?.length) setError('A reserva já tinha sido alterada. Atualize a página.')
    else onChange()
  }

  return (
    <article className="card reservation">
      <div
        className="dateblock"
        role="img"
        aria-label={`De ${formatDate(r.start_date)} a ${formatDate(r.end_date)}`}
      >
        <strong>{from.day}</strong>
        <span>{from.month}</span>
        <small>
          {r.start_date === r.end_date ? 'um dia' : `até ${to.day} ${to.month}`}
        </small>
      </div>

      <div className="reservation-info">
        <h3>{r.name}</h3>
        <p>
          <strong>{r.requester_name}</strong>
        </p>
        <p className="muted">
          <a href={`mailto:${r.requester_email}`}>{r.requester_email}</a>
          {r.requester_phone && (
            <>
              {' · '}
              <span className="nowrap">{r.requester_phone}</span>
            </>
          )}
        </p>
        <ItemList
          items={r.items.map((i) => ({
            quantity: i.quantity,
            name: i.material?.name ?? 'Material',
            code: i.material?.code ?? i.material_id,
          }))}
        />
        {r.notes && <p className="notes muted">“{r.notes}”</p>}
      </div>

      <div className="reservation-side">
        <div className="row">
          {overdue && <span className="badge badge-overdue">Em atraso</span>}
          <StatusBadge status={r.status} />
        </div>
        {actions[r.status] && (
          <div className="row">
            {actions[r.status]!.map((a) => (
              <button
                key={a.to}
                className={`btn btn-sm ${a.danger ? 'btn-danger' : 'btn-primary'}`}
                disabled={busy}
                onClick={() => move(a.to, a.label, a.danger)}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <ErrorBox message={error} />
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
