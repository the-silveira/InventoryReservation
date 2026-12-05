import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftIcon, PlusIcon } from '../../icons'
import { supabase, useLoad } from '../../lib'
import {
  createCategory,
  createLocation,
  deleteCategory,
  deleteLocation,
  toTree,
  updateCategory,
  updateLocation,
  useCategories,
  useLocations,
  withDescendants,
  type TreeNode,
} from '../../taxonomy'
import { ErrorBox, Loading, plural } from '../../ui'
import { NameEditor, ParentSelect } from './pickers'

type Used = { category_id: string | null; location_id: string | null }

/** Gestão das categorias e dos locais. */
export default function Organize() {
  const materials = useLoad<Used[]>(
    () => supabase.from('materials').select('category_id, location_id'),
    [],
  )
  const count = (key: keyof Used, id: string) =>
    materials.data?.filter((m) => m[key] === id).length ?? 0

  return (
    <div>
      <Link to="/admin/material" className="back">
        <ArrowLeftIcon size={16} /> Material
      </Link>
      <h1>Categorias e locais</h1>
      <div className="organize">
        <Categories count={(id) => count('category_id', id)} />
        <Locations count={(id) => count('location_id', id)} />
      </div>
    </div>
  )
}

const materialsLabel = (n: number) => (n ? plural(n, 'material', 'materiais') : '')

/** Grupos e, dentro de cada um, categorias. */
function Categories({ count }: { count: (id: string) => number }) {
  const list = useCategories()
  const all = list.data ?? []
  const nodes = toTree(all)
  const groups = nodes.filter((n) => n.depth === 0)
  const [editing, setEditing] = useState<Editing>(null)
  const [error, setError] = useState('')

  /** Depois de gravar: fecha o campo e volta a ler. */
  const done = (message: string) => {
    if (!message) {
      setEditing(null)
      list.reload()
    }
    return message
  }

  async function remove(node: TreeNode) {
    if (!window.confirm(`Apagar "${node.path}"?`)) return
    const message = await deleteCategory(node.id)
    setError(message)
    if (!message) list.reload()
  }

  const add = (parent: string | null) => (
    <NameEditor
      label={parent ? 'Nome da nova categoria' : 'Nome do novo grupo'}
      action="Criar"
      onCancel={() => setEditing(null)}
      onSave={async (name) => done((await createCategory(name, parent)).error)}
    />
  )

  /** Material do grupo inteiro, ou só da categoria. */
  const total = (node: TreeNode) =>
    [...withDescendants(all, node.id)].reduce((sum, id) => sum + count(id), 0)

  return (
    <section className="card">
      <h2>Categorias</h2>
      <p className="muted">Em dois níveis: grupos e, dentro de cada um, categorias.</p>
      {editing?.mode === 'root' ? (
        add(null)
      ) : (
        <button className="btn btn-sm" onClick={() => setEditing({ id: '', mode: 'root' })}>
          <PlusIcon size={14} /> Novo grupo
        </button>
      )}
      <ErrorBox message={list.error || error} />
      {list.loading && !list.data && <Loading />}
      {list.data?.length === 0 && <p className="muted">Ainda não há grupos.</p>}

      <ul className="tree">
        {nodes.map((node) => {
          const isGroup = node.depth === 0
          const hasChildren = all.some((c) => c.parent_id === node.id)
          return (
            <li key={node.id} style={{ '--depth': node.depth } as React.CSSProperties}>
              {editing?.id === node.id && editing.mode === 'edit' ? (
                <EditItem
                  node={node}
                  label={isGroup ? 'Nome do grupo' : 'Nome da categoria'}
                  parentLabel="Grupo"
                  none="(nenhum: é um grupo)"
                  // Um grupo com categorias não pode passar a categoria.
                  parents={hasChildren ? null : groups.filter((g) => g.id !== node.id)}
                  onCancel={() => setEditing(null)}
                  onSave={async (name, parent) => done(await updateCategory(node.id, name, parent))}
                />
              ) : (
                <div className="tree-row">
                  <span className="tree-name">
                    {isGroup ? <strong>{node.name}</strong> : <span>{node.name}</span>}
                    <span className="muted">{materialsLabel(total(node))}</span>
                  </span>
                  {isGroup && (
                    <button
                      className="btn btn-sm"
                      aria-label={`Nova categoria em ${node.name}`}
                      onClick={() => setEditing({ id: node.id, mode: 'child' })}
                    >
                      <PlusIcon size={14} /> Categoria
                    </button>
                  )}
                  <button
                    className="btn btn-sm"
                    aria-label={`Editar ${node.name}`}
                    onClick={() => setEditing({ id: node.id, mode: 'edit' })}
                  >
                    Editar
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    aria-label={`Apagar ${node.name}`}
                    onClick={() => remove(node)}
                  >
                    Apagar
                  </button>
                </div>
              )}
              {editing?.id === node.id && editing.mode === 'child' && add(node.id)}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type Editing = { id: string; mode: 'edit' | 'child' } | { id: ''; mode: 'root' } | null

function Locations({ count }: { count: (id: string) => number }) {
  const list = useLocations()
  const all = list.data ?? []
  const nodes = toTree(all)
  const [editing, setEditing] = useState<Editing>(null)
  const [error, setError] = useState('')

  const done = (message: string) => {
    if (!message) {
      setEditing(null)
      list.reload()
    }
    return message
  }

  async function remove(node: TreeNode) {
    if (!window.confirm(`Apagar o local "${node.path}"?`)) return
    const message = await deleteLocation(node.id)
    setError(message)
    if (!message) list.reload()
  }

  const add = (parent: string | null) => (
    <NameEditor
      label="Nome do novo local"
      action="Criar"
      onCancel={() => setEditing(null)}
      onSave={async (name) => done((await createLocation(name, parent)).error)}
    />
  )

  return (
    <section className="card">
      <h2>Locais</h2>
      <p className="muted">Um local pode ter outros lá dentro, sem limite de níveis.</p>
      {editing?.mode === 'root' ? (
        add(null)
      ) : (
        <button className="btn btn-sm" onClick={() => setEditing({ id: '', mode: 'root' })}>
          <PlusIcon size={14} /> Novo local principal
        </button>
      )}
      <ErrorBox message={list.error || error} />
      {list.loading && !list.data && <Loading />}
      {list.data?.length === 0 && <p className="muted">Ainda não há locais.</p>}

      <ul className="tree">
        {nodes.map((node) => (
          <li key={node.id} style={{ '--depth': Math.min(node.depth, 6) } as React.CSSProperties}>
            {editing?.id === node.id && editing.mode === 'edit' ? (
              <EditItem
                node={node}
                label="Nome do local"
                // Nunca para dentro de si próprio.
                parents={nodes.filter((n) => !withDescendants(all, node.id).has(n.id))}
                onCancel={() => setEditing(null)}
                onSave={async (name, parent) => done(await updateLocation(node.id, name, parent))}
              />
            ) : (
              <div className="tree-row">
                <span className="tree-name" title={node.path}>
                  <strong>{node.name}</strong>
                  <span className="muted">{materialsLabel(count(node.id))}</span>
                </span>
                <button
                  className="btn btn-sm"
                  aria-label={`Novo local dentro de ${node.name}`}
                  onClick={() => setEditing({ id: node.id, mode: 'child' })}
                >
                  <PlusIcon size={14} /> Dentro
                </button>
                <button
                  className="btn btn-sm"
                  aria-label={`Editar ${node.name}`}
                  onClick={() => setEditing({ id: node.id, mode: 'edit' })}
                >
                  Editar
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  aria-label={`Apagar ${node.name}`}
                  onClick={() => remove(node)}
                >
                  Apagar
                </button>
              </div>
            )}
            {editing?.id === node.id && editing.mode === 'child' && add(node.id)}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Mudar o nome ou mover para dentro de outro (parents null: não se pode mover). */
function EditItem({
  node,
  label,
  parentLabel,
  none,
  parents,
  onSave,
  onCancel,
}: {
  node: TreeNode
  label: string
  parentLabel?: string
  none?: string
  parents: TreeNode[] | null
  onSave: (name: string, parent: string | null) => Promise<string>
  onCancel: () => void
}) {
  const [parent, setParent] = useState(node.parent_id)

  return (
    <NameEditor
      label={label}
      initial={node.name}
      action="Guardar"
      onCancel={onCancel}
      onSave={(name) => onSave(name, parent)}
    >
      {parents && (
        <ParentSelect
          label={parentLabel}
          none={none}
          nodes={parents}
          value={parent}
          onChange={setParent}
        />
      )}
    </NameEditor>
  )
}
