import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useAuth } from './auth'
import { todayISO } from './lib'

/** A reserva que está a ser preparada, antes de ser enviada. */
export type Draft = {
  name: string
  start: string
  end: string
  notes: string
  /** id do material → unidades */
  items: Record<string, number>
}

const emptyDraft = (): Draft => ({ name: '', start: '', end: '', notes: '', items: {} })

type DraftContext = {
  draft: Draft
  /** Quantos materiais diferentes estão na reserva. */
  count: number
  update: (changes: Partial<Draft>) => void
  /** Zero retira o material. */
  setQuantity: (materialId: string, quantity: number) => void
  clear: () => void
}

const Context = createContext<DraftContext>({
  draft: emptyDraft(),
  count: 0,
  update: () => {},
  setQuantity: () => {},
  clear: () => {},
})

export const useDraft = () => useContext(Context)

function load(key: string): Draft {
  if (!key) return emptyDraft()
  try {
    const saved: Draft = { ...emptyDraft(), ...JSON.parse(localStorage.getItem(key) ?? '{}') }
    // Datas que entretanto passaram têm de ser escolhidas outra vez.
    if (saved.start && saved.start < todayISO()) return { ...saved, start: '', end: '' }
    return saved
  } catch {
    return emptyDraft()
  }
}

export function DraftProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  // Um rascunho por utilizador, guardado neste dispositivo.
  const key = session ? `reserva:${session.user.id}` : ''
  const [state, setState] = useState(() => ({ key, draft: load(key) }))

  if (state.key !== key) setState({ key, draft: load(key) })
  const draft = state.key === key ? state.draft : emptyDraft()

  useEffect(() => {
    if (state.key) localStorage.setItem(state.key, JSON.stringify(state.draft))
  }, [state])

  const change = (next: (draft: Draft) => Draft) =>
    setState((s) => ({ ...s, draft: next(s.draft) }))

  return (
    <Context.Provider
      value={{
        draft,
        count: Object.keys(draft.items).length,
        update: (changes) => change((d) => ({ ...d, ...changes })),
        setQuantity: (id, quantity) =>
          change((d) => {
            const items = { ...d.items }
            if (quantity < 1) delete items[id]
            else items[id] = quantity
            return { ...d, items }
          }),
        clear: () => change(emptyDraft),
      }}
    >
      {children}
    </Context.Provider>
  )
}
