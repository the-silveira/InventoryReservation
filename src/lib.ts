import { createClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost:54321', key || 'sem-chave')

export type Material = {
  id: string
  code: string
  name: string
  description: string
  category_id: string | null
  location_id: string | null
  /** Preenchidos pela base de dados a partir das listas. */
  category_group: string
  category: string
  location: string
  total_quantity: number
  image_url: string | null
  active: boolean
}

/** Abas do catálogo; cada uma apanha os grupos cujo nome contém o slug. */
export const TABS = [
  { slug: 'cozinha', label: 'Cozinha' },
  { slug: 'jogos', label: 'Jogos' },
  { slug: 'acampamento', label: 'Acampamento' },
  { slug: 'oficina', label: 'Oficina' },
  { slug: 'comida', label: 'Comida' },
] as const
export const OTHER_TAB = { slug: 'outros', label: 'Outros' } as const
export const GARRAFEIRA_TAB = { slug: 'garrafeira', label: 'Garrafeira' } as const
/** Pela ordem em que aparecem; a garrafeira fica à parte. */
export const ALL_TABS = [...TABS, OTHER_TAB, GARRAFEIRA_TAB]

export function tabOf(m: Pick<Material, 'category_group'>): string {
  const group = m.category_group.toLowerCase()
  // Igual à regra da base de dados (migração garrafeira).
  if (group === 'garrafeira') return GARRAFEIRA_TAB.slug
  return TABS.find((t) => group.includes(t.slug))?.slug ?? OTHER_TAB.slug
}

/** "Material de cozinha › Talheres" */
export const categoryLabel = (m: Pick<Material, 'category_group' | 'category'>) =>
  [m.category_group, m.category].filter(Boolean).join(' › ')

export type Status = 'pending' | 'approved' | 'picked_up' | 'returned' | 'rejected' | 'cancelled'

export type ReservationItem = {
  material_id: string
  quantity: number
  lost_quantity: number
  material: {
    name: string
    code: string
    location: string
    category: string
    image_url: string | null
  } | null
}

/** Um pedido: nome, datas e um conjunto de materiais. */
export type Reservation = {
  id: string
  name: string
  requester_name: string
  requester_email: string
  requester_phone: string
  /** Datas pedidas. */
  start_date: string
  end_date: string
  /** Marcadas pelo administrador ao aprovar. */
  pickup_date: string | null
  return_date: string | null
  notes: string
  status: Status
  items: ReservationItem[]
}

export const RESERVATION_SELECT =
  '*, items:reservation_items(material_id, quantity, lost_quantity, material:materials(name, code, location, category, image_url))'

/** As datas que contam: as marcadas na aprovação ou, até lá, as pedidas. */
export const reservationDates = (r: Reservation) => ({
  from: r.pickup_date ?? r.start_date,
  to: r.return_date ?? r.end_date,
})

export const isOverdue = (r: Reservation) =>
  r.status === 'picked_up' && reservationDates(r).to < todayISO()

export type Profile = {
  user_id: string
  name: string
  email: string
  phone: string
  role: 'admin' | 'user'
  active: boolean
  /** Pode ver e pedir o que está na garrafeira (os administradores podem sempre). */
  garrafeira: boolean
}

export const roleLabel: Record<Profile['role'], string> = {
  admin: 'Administrador',
  user: 'Utilizador',
}

export const MIN_PASSWORD = 8

/** Palavra-passe temporária, sem caracteres que se confundam (0/O, 1/l). */
export function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => chars[n % chars.length]).join('')
}

type AccountsRequest =
  | {
      action: 'create'
      name: string
      email: string
      phone: string
      role: Profile['role']
      password: string
    }
  | { action: 'password'; user_id: string; password: string }

/** Chama a função "contas" do Supabase. Devolve a mensagem de erro, ou ''. */
export async function callAccounts(body: AccountsRequest): Promise<string> {
  const { error } = await supabase.functions.invoke('contas', { body })
  if (!error) return ''
  const response = (error as { context?: unknown }).context
  if (response instanceof Response) {
    const detail = await response.json().catch(() => null)
    if (detail?.error) return detail.error
  }
  return 'Não foi possível contactar a função "contas". Confirme que está publicada no Supabase (ver README).'
}

export const statusLabel: Record<Status, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  picked_up: 'Entregue',
  returned: 'Devolvida',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
}

/** Data de hoje em Portugal, no formato AAAA-MM-DD (igual à base de dados). */
export const todayISO = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(new Date())

export const formatDate = (iso: string) => iso.split('-').reverse().join('/')

export const siteUrl = (
  (import.meta.env.VITE_SITE_URL as string | undefined) ||
  window.location.origin + window.location.pathname
)
  .replace(/index\.html$/, '')
  .replace(/\/?$/, '/')

export const materialUrl = (code: string) => `${siteUrl}#/material/${encodeURIComponent(code)}`

export const isLocalSite = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(siteUrl)

type Result<T> = { data: T | null; error: { message: string } | null }

/** Carrega dados do Supabase e volta a carregar quando as dependências mudam. */
export function useLoad<T>(query: () => PromiseLike<Result<T>>, deps: unknown[]) {
  const [state, setState] = useState({ data: null as T | null, error: '', loading: true })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    query().then(({ data, error }) => {
      if (alive) setState({ data, error: error?.message ?? '', loading: false })
    })
    return () => {
      alive = false
    }
  }, [...deps, tick])

  return { ...state, reload: () => setTick((t) => t + 1) }
}

/** Unidades livres de cada material entre duas datas; data null enquanto não se sabe. */
export function useAvailability(ids: string[], start: string, end: string) {
  const key =
    ids.length && start && end && end >= start ? `${start}|${end}|${[...ids].sort().join()}` : ''
  const [state, setState] = useState({
    key: '',
    data: null as Record<string, number> | null,
    error: '',
  })

  useEffect(() => {
    if (!key) return
    let alive = true
    Promise.all(
      ids.map(async (id) => {
        const result = await supabase.rpc('get_availability', {
          p_material_id: id,
          p_start: start,
          p_end: end,
        })
        return { id, ...result }
      }),
    ).then((results) => {
      if (!alive) return
      const error = results.find((r) => r.error)?.error?.message ?? ''
      const data = error ? null : Object.fromEntries(results.map((r) => [r.id, r.data as number]))
      setState({ key, data, error })
    })
    return () => {
      alive = false
    }
  }, [key])

  return key && state.key === key ? state : { data: null, error: '' }
}
