import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import { useDraft } from '../draft'
import { ArrowRightIcon, GlassIcon, PlusIcon, SearchIcon } from '../icons'
import {
  categoryLabel,
  GARRAFEIRA_TAB,
  OTHER_TAB,
  supabase,
  TABS,
  tabOf,
  useLoad,
  type Material,
} from '../lib'
import { AssetTag, Empty, ErrorBox, Loading, MaterialMedia, plural, Stepper } from '../ui'

export default function Catalog() {
  const { hasGarrafeira } = useAuth()
  const { draft } = useDraft()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const { data, error, loading } = useLoad<Material[]>(
    () => supabase.from('materials').select('*').eq('active', true).order('name'),
    [hasGarrafeira],
  )

  const all = data ?? []
  // A garrafeira tem página própria.
  const materials = all.filter((m) => tabOf(m) !== GARRAFEIRA_TAB.slug)
  const tabs = [
    ...TABS,
    ...(materials.some((m) => tabOf(m) === OTHER_TAB.slug) ? [OTHER_TAB] : []),
  ]
  const tab = tabs.find((t) => t.slug === params.get('aba'))?.slug ?? TABS[0].slug
  const inDraft = (slug: string) => all.filter((m) => draft.items[m.id] && tabOf(m) === slug).length
  const inTab = materials.filter((m) => tabOf(m) === tab)
  // Em "Outros" há vários grupos; nas restantes abas filtra-se pela categoria.
  const sub = (m: Material) => (tab === OTHER_TAB.slug ? m.category_group : m.category)
  const categories = [...new Set(inTab.map(sub).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt'),
  )
  const term = search.trim().toLowerCase()
  // A procura percorre todas as abas.
  const shown = term
    ? materials.filter((m) =>
        `${m.name} ${m.code} ${m.description} ${categoryLabel(m)}`.toLowerCase().includes(term),
      )
    : inTab.filter((m) => !category || sub(m) === category)

  const openTab = (slug: string) => {
    setParams({ aba: slug }, { replace: true })
    setCategory('')
    setSearch('')
  }

  return (
    <>
      <section className="hero">
        <HeroArt />
        <h1>Que material precisa?</h1>
        <p>Escolha em cada aba: a mesma reserva junta material de todas. Depois dê-lhe um nome, escolha as datas e envie.</p>
        <label className="search">
          <SearchIcon size={20} />
          <input
            type="search"
            placeholder="Procurar em todas as abas"
            aria-label="Procurar"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </section>

      <nav className="type-tabs" aria-label="Tipo de material">
        {tabs.map((t) => {
          const n = inDraft(t.slug)
          return (
            <button
              key={t.slug}
              className="type-tab"
              aria-pressed={!term && tab === t.slug}
              onClick={() => openTab(t.slug)}
            >
              {t.label}
              {n > 0 && (
                <span className="count" aria-label={`${n} na reserva`}>
                  {n}
                </span>
              )}
            </button>
          )
        })}
        {hasGarrafeira && (
          <Link to="/garrafeira" className="type-tab type-tab-cellar">
            <GlassIcon size={16} /> {GARRAFEIRA_TAB.label}
            {inDraft(GARRAFEIRA_TAB.slug) > 0 && (
              <span className="count">{inDraft(GARRAFEIRA_TAB.slug)}</span>
            )}
          </Link>
        )}
      </nav>

      {term ? (
        <p className="muted">
          {plural(shown.length, 'resultado', 'resultados')} em todas as abas
        </p>
      ) : (
        categories.length > 1 && (
          <div className="chips chips-sub" role="group" aria-label="Categoria">
            {['', ...categories].map((name) => (
              <button
                key={name}
                className="chip"
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
              >
                {name || 'Todas'}
              </button>
            ))}
          </div>
        )
      )}

      <ErrorBox message={error} />
      {loading && <Loading />}
      {!loading && !error && shown.length === 0 && (
        <Empty title="Nada para mostrar">
          {term ? 'Experimente outra palavra.' : 'Ainda não há material nesta aba.'}
        </Empty>
      )}

      <MaterialGrid materials={shown} />
      <DraftBar />
    </>
  )
}

export function MaterialGrid({ materials }: { materials: Material[] }) {
  const { isActive } = useAuth()
  const { draft, setQuantity } = useDraft()
  return (
    <div className="grid">
      {materials.map((m) => {
        const inDraft = isActive ? (draft.items[m.id] ?? 0) : 0
        return (
          <article key={m.id} className={inDraft ? 'material-card in-draft' : 'material-card'}>
            <Link to={`/material/${m.code}`} className="material-link">
              <MaterialMedia material={m} />
              <div className="card-body">
                <AssetTag code={m.code} />
                <strong>{m.name}</strong>
                {m.category_group && <span className="card-meta">{categoryLabel(m)}</span>}
              </div>
            </Link>
            <div className="card-foot">
              <span>
                {inDraft
                  ? `de ${m.total_quantity}`
                  : plural(m.total_quantity, 'unidade', 'unidades')}
              </span>
              {!isActive ? (
                <Link to={`/material/${m.code}`}>
                  Ver <ArrowRightIcon size={16} />
                </Link>
              ) : inDraft ? (
                <Stepper
                  label={`Unidades de ${m.name} na reserva`}
                  value={inDraft}
                  max={m.total_quantity}
                  onChange={(n) => setQuantity(m.id, n)}
                  onRemove={() => setQuantity(m.id, 0)}
                />
              ) : (
                <button
                  className="btn btn-sm"
                  disabled={m.total_quantity < 1}
                  aria-label={`Adicionar ${m.name} à reserva`}
                  onClick={() => setQuantity(m.id, 1)}
                >
                  <PlusIcon size={14} /> Adicionar
                </button>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

/** A reserva em preparação, sempre à mão enquanto se escolhe. */
export function DraftBar() {
  const { isActive } = useAuth()
  const { draft, count } = useDraft()
  if (!isActive || count === 0) return null
  const units = Object.values(draft.items).reduce((sum, n) => sum + n, 0)
  return (
    <div className="draft-bar">
      <strong>
        <span className="nowrap">{plural(count, 'material', 'materiais')} ·</span>{' '}
        <span className="nowrap">{plural(units, 'unidade', 'unidades')}</span>
      </strong>
      <Link to="/reserva" className="btn btn-primary">
        Continuar <ArrowRightIcon size={16} />
      </Link>
    </div>
  )
}

/** Etiqueta decorativa no canto do cabeçalho. */
function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 200 270" aria-hidden="true">
      <rect x="4" y="4" width="192" height="262" rx="26" fill="currentColor" />
      <circle cx="100" cy="34" r="11" fill="var(--pine)" />
      <g fill="var(--pine-dark)">
        {[
          [40, 66],
          [118, 66],
          [40, 144],
        ].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <path
              d={`M${x} ${y}h42v42h-42z M${x + 8} ${y + 8}v26h26v-26z`}
              fillRule="evenodd"
            />
            <rect x={x + 14} y={y + 14} width="14" height="14" />
          </g>
        ))}
        <path d="M92 66h14v14H92zM92 94h14v28H92zM40 118h28v14H40zM80 122h26v14H80zM118 118h14v28h-14zM146 130h14v14h-14zM92 144h14v14H92zM106 158h26v14h-26zM146 158h14v28h-14zM92 172h14v14H92zM120 186h26v-14h-14v-1h-12z" />
        <rect x="52" y="214" width="96" height="10" rx="5" />
        <rect x="70" y="234" width="60" height="8" rx="4" />
      </g>
    </svg>
  )
}
