import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PlusIcon, SearchIcon } from '../../icons'
import { categoryLabel, supabase, useLoad, type Material } from '../../lib'
import { AssetTag, Empty, ErrorBox, Loading, MaterialMedia } from '../../ui'
import { removeImage } from './MaterialForm'

export default function Materials() {
  const [search, setSearch] = useState('')
  const [actionError, setActionError] = useState('')
  const { data, error, loading, reload } = useLoad<Material[]>(
    () => supabase.from('materials').select('*').order('code'),
    [],
  )
  const term = search.trim().toLowerCase()
  const shown = (data ?? []).filter((m) =>
    `${m.name} ${m.code} ${categoryLabel(m)} ${m.location}`.toLowerCase().includes(term),
  )

  async function remove(m: Material) {
    if (!window.confirm(`Apagar "${m.name}" (${m.code})? Não é possível recuperar.`)) return
    setActionError('')
    const { error } = await supabase.from('materials').delete().eq('id', m.id)
    if (error) {
      setActionError(
        // 23503 até ao Postgres 17; 23001 a partir do 18.
        error.code === '23503' || error.code === '23001'
          ? `"${m.name}" tem reservas associadas. Edite-o e desligue "Disponível para reserva".`
          : error.message,
      )
      return
    }
    await removeImage(m.image_url)
    reload()
  }

  return (
    <>
      <div className="page-head">
        <h1>Material</h1>
        <div className="row">
          <Link to="/admin/material/organizacao" className="btn">
            Categorias e locais
          </Link>
          <Link to="/admin/material/novo" className="btn btn-primary">
            <PlusIcon /> Adicionar material
          </Link>
        </div>
      </div>
      <label className="search search-compact">
        <SearchIcon />
        <input
          type="search"
          placeholder="Procurar"
          aria-label="Procurar"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="alerts">
        <ErrorBox message={error || actionError} />
      </div>
      {loading && !data && <Loading />}
      {!loading && !error && shown.length === 0 && (
        <Empty title={data?.length ? 'Nada encontrado' : 'Ainda não há material'}>
          {data?.length ? 'Experimente outra palavra.' : 'Comece em "Adicionar material".'}
        </Empty>
      )}
      <ul className="list">
        {shown.map((m) => (
          <li key={m.id} className="card material-row">
            <MaterialMedia material={m} />
            <div className="material-row-info">
              <Link to={`/material/${m.code}`}>{m.name}</Link>
              <span className="row">
                <AssetTag code={m.code} />
                {!m.active && <span className="badge">Inativo</span>}
              </span>
              <span className="muted">{[categoryLabel(m), m.location].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="units">
              <strong>{m.total_quantity}</strong>
              <span>{m.total_quantity === 1 ? 'unidade' : 'unidades'}</span>
            </div>
            <div className="row">
              <Link to={`/admin/material/${m.id}`} className="btn btn-sm">
                Editar
              </Link>
              <Link to={`/admin/qr?codigo=${m.code}`} className="btn btn-sm">
                QR
              </Link>
              <button className="btn btn-sm btn-danger" onClick={() => remove(m)}>
                Apagar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
