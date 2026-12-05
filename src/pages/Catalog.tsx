import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { useDraft } from '../draft'
import { ArrowRightIcon, PlusIcon, SearchIcon } from '../icons'
import { categoryLabel, supabase, useLoad, type Material } from '../lib'
import { AssetTag, Empty, ErrorBox, Loading, MaterialMedia, plural, Stepper } from '../ui'

export default function Catalog() {
  const { isActive } = useAuth()
  const { draft, count, setQuantity } = useDraft()
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [category, setCategory] = useState('')
  const { data, error, loading } = useLoad<Material[]>(
    () => supabase.from('materials').select('*').eq('active', true).order('name'),
    [],
  )

  const materials = data ?? []
  const unique = (values: string[]) =>
    [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'))
  // Só aparecem grupos e categorias que têm material.
  const groups = unique(materials.map((m) => m.category_group))
  const categories = unique(materials.filter((m) => m.category_group === group).map((m) => m.category))
  const units = Object.values(draft.items).reduce((sum, n) => sum + n, 0)
  const term = search.trim().toLowerCase()
  const shown = materials.filter(
    (m) =>
      (!group || m.category_group === group) &&
      (!category || m.category === category) &&
      (!term ||
        `${m.name} ${m.code} ${m.description} ${categoryLabel(m)}`.toLowerCase().includes(term)),
  )

  return (
    <>
      <section className="hero">
        <HeroArt />
        <h1>Que material precisa?</h1>
        <p>Junte o material de que precisa, dê um nome à reserva, escolha as datas e envie.</p>
        <label className="search">
          <SearchIcon size={20} />
          <input
            type="search"
            placeholder="Nome ou código"
            aria-label="Procurar"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </section>

      {groups.length > 0 && (
        <div className="chips" role="group" aria-label="Grupo">
          {['', ...groups].map((g) => (
            <button
              key={g}
              className="chip"
              aria-pressed={group === g}
              onClick={() => {
                setGroup(g)
                setCategory('')
              }}
            >
              {g || 'Tudo'}
            </button>
          ))}
        </div>
      )}
      {group && categories.length > 0 && (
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
      )}

      <ErrorBox message={error} />
      {loading && <Loading />}
      {!loading && !error && shown.length === 0 && (
        <Empty title="Nada para mostrar">
          {materials.length
            ? 'Experimente outra palavra ou categoria.'
            : 'Ainda não há material disponível para reserva.'}
        </Empty>
      )}

      <div className="grid">
        {shown.map((m) => {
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

      {isActive && count > 0 && (
        <div className="draft-bar">
          <strong>
            <span className="nowrap">{plural(count, 'material', 'materiais')} ·</span>{' '}
            <span className="nowrap">{plural(units, 'unidade', 'unidades')}</span>
          </strong>
          <Link to="/reserva" className="btn btn-primary">
            Continuar <ArrowRightIcon size={16} />
          </Link>
        </div>
      )}
    </>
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
