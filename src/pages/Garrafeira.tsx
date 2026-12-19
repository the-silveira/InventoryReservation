import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { ArrowLeftIcon } from '../icons'
import { supabase, useLoad, type Material } from '../lib'
import { Empty, ErrorBox, Loading } from '../ui'
import { DraftBar, MaterialGrid } from './Catalog'

// Só controla o que se mostra: a base de dados esconde este material a quem não tem permissão.
export default function Garrafeira() {
  const { loading, session, hasGarrafeira } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/entrar" state={{ from: '/garrafeira' }} replace />
  if (!hasGarrafeira) {
    return (
      <Empty title="Acesso reservado">
        A garrafeira exige uma permissão especial. Fale com o administrador.
      </Empty>
    )
  }
  return <Cellar />
}

function Cellar() {
  const [category, setCategory] = useState('')
  const { data, error, loading } = useLoad<Material[]>(
    () =>
      supabase
        .from('materials')
        .select('*')
        .eq('active', true)
        .ilike('category_group', 'garrafeira')
        .order('name'),
    [],
  )
  const materials = data ?? []
  const categories = [...new Set(materials.map((m) => m.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt'),
  )
  const shown = materials.filter((m) => !category || m.category === category)

  return (
    <div className="cellar">
      <Link to="/" className="back">
        <ArrowLeftIcon size={16} /> Catálogo
      </Link>
      <header className="cellar-head">
        <span className="cellar-eyebrow">Acesso reservado</span>
        <h1>Garrafeira</h1>
        <p>
          Bebidas alcoólicas, disponíveis apenas para contas autorizadas. Podem juntar-se à mesma
          reserva que o restante material e ficam sujeitas a aprovação.
        </p>
      </header>

      {categories.length > 1 && (
        <div className="chips" role="group" aria-label="Categoria">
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
        <Empty title="A garrafeira está vazia">
          O administrador acrescenta bebidas pondo-as no grupo Garrafeira.
        </Empty>
      )}
      <MaterialGrid materials={shown} />
      <DraftBar />
    </div>
  )
}
