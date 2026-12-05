// Escolher (ou criar na hora) a categoria e o local de um material.
import { useState, type ReactNode } from 'react'
import { PlusIcon } from '../../icons'
import {
  createCategory,
  createLocation,
  toTree,
  useCategories,
  useLocations,
  type TreeNode,
} from '../../taxonomy'
import { ErrorBox } from '../../ui'

/**
 * Campo de nome com Guardar e Cancelar. Não usa <form> porque pode estar dentro
 * do formulário do material: Enter guarda só este campo.
 */
export function NameEditor({
  label,
  initial = '',
  action,
  onSave,
  onCancel,
  children,
}: {
  label: string
  initial?: string
  action: string
  onSave: (name: string) => Promise<string>
  onCancel: () => void
  children?: ReactNode
}) {
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!name.trim() || busy) return
    setBusy(true)
    const message = await onSave(name)
    // Com sucesso, quem chamou fecha o campo.
    if (message) {
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div className="inline-edit">
      <input
        autoFocus
        aria-label={label}
        placeholder={label}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          }
          if (e.key === 'Escape') onCancel()
        }}
      />
      {children}
      <div className="row">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={save}>
          {action}
        </button>
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      <ErrorBox message={error} />
    </div>
  )
}

/** Escolha de onde fica um local ou categoria: a primeira opção quer dizer no topo. */
export function ParentSelect({
  label = 'Dentro de',
  none = '(nenhum: local principal)',
  nodes,
  value,
  onChange,
}: {
  label?: string
  none?: string
  nodes: TreeNode[]
  value: string | null
  onChange: (id: string | null) => void
}) {
  return (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{none}</option>
        {nodes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.path}
          </option>
        ))}
      </select>
    </label>
  )
}

type PickerProps = { value: string | null; onChange: (id: string | null) => void }

export function CategoryPicker({ value, onChange }: PickerProps) {
  const list = useCategories()
  const nodes = toTree(list.data ?? [])
  const [adding, setAdding] = useState(false)
  const [group, setGroup] = useState<string | null>(null)

  return (
    <div className="field">
      <label htmlFor="category">Categoria</label>
      {adding ? (
        <NameEditor
          label="Nome da nova categoria"
          action="Criar"
          onCancel={() => setAdding(false)}
          onSave={async (name) => {
            const { id, error } = await createCategory(name, group)
            if (!error) {
              list.reload()
              onChange(id!)
              setAdding(false)
            }
            return error
          }}
        >
          <ParentSelect
            label="Grupo"
            none="(nenhum: criar um grupo novo)"
            nodes={nodes.filter((n) => n.depth === 0)}
            value={group}
            onChange={setGroup}
          />
        </NameEditor>
      ) : (
        <div className="picker">
          <select id="category" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
            <option value="">Sem categoria</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.path}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => {
              // Por omissão, no grupo do que está escolhido.
              const chosen = nodes.find((n) => n.id === value)
              setGroup(chosen ? (chosen.parent_id ?? chosen.id) : null)
              setAdding(true)
            }}
          >
            <PlusIcon /> Nova
          </button>
        </div>
      )}
      <ErrorBox message={list.error} />
    </div>
  )
}

export function LocationPicker({ value, onChange }: PickerProps) {
  const list = useLocations()
  const nodes = toTree(list.data ?? [])
  const [adding, setAdding] = useState(false)
  const [parent, setParent] = useState<string | null>(null)

  return (
    <div className="field">
      <label htmlFor="location">Local de armazenamento</label>
      {adding ? (
        <NameEditor
          label="Nome do novo local"
          action="Criar"
          onCancel={() => setAdding(false)}
          onSave={async (name) => {
            const { id, error } = await createLocation(name, parent)
            if (!error) {
              list.reload()
              onChange(id!)
              setAdding(false)
            }
            return error
          }}
        >
          <ParentSelect nodes={nodes} value={parent} onChange={setParent} />
        </NameEditor>
      ) : (
        <div className="picker">
          <select id="location" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
            <option value="">Sem local</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.path}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => {
              // O novo local fica, por omissão, dentro do que está escolhido.
              setParent(value)
              setAdding(true)
            }}
          >
            <PlusIcon /> Novo
          </button>
        </div>
      )}
      <ErrorBox message={list.error} />
    </div>
  )
}
