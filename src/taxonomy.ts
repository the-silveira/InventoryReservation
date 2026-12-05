// Categorias (grupo › categoria) e locais (árvore sem limite).
import { supabase, useLoad } from './lib'

type Item = { id: string; name: string; parent_id: string | null }
export type Category = Item
export type Location = Item
/** Com a posição na árvore e o caminho completo. */
export type TreeNode = Item & { depth: number; path: string }

/** Por ordem de árvore: cada um seguido dos que estão dentro dele. */
export function toTree(items: Item[]): TreeNode[] {
  const walk = (parent: string | null, depth: number, prefix: string): TreeNode[] =>
    items
      .filter((l) => l.parent_id === parent)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt', { numeric: true }))
      .flatMap((l) => {
        const path = prefix ? `${prefix} › ${l.name}` : l.name
        return [{ ...l, depth, path }, ...walk(l.id, depth + 1, path)]
      })
  return walk(null, 0, '')
}

/** Um local e tudo o que está dentro dele (para onde não pode ser movido). */
export function withDescendants(items: Item[], id: string): Set<string> {
  const found = new Set([id])
  for (const node of toTree(items)) {
    if (node.parent_id && found.has(node.parent_id)) found.add(node.id)
  }
  return found
}

export const useCategories = () =>
  useLoad<Category[]>(() => supabase.from('categories').select('*').order('name'), [])

export const useLocations = () =>
  useLoad<Location[]>(() => supabase.from('locations').select('*').order('name'), [])

type DbError = { code?: string; message: string } | null

function explain(error: DbError, duplicate: string, inUse = ''): string {
  if (!error) return ''
  if (error.code === '23505') return duplicate
  // 23503 até ao Postgres 17; 23001 a partir do 18.
  if (inUse && (error.code === '23503' || error.code === '23001')) return inUse
  if (error.code === '23514') return 'Nome inválido: até 80 letras, sem o carácter ›.'
  return error.message
}

const sameCategory = 'Já existe um grupo ou categoria com esse nome nesse sítio.'
const sameLocation = 'Já existe um local com esse nome nesse sítio.'

// Cada operação devolve a mensagem de erro, ou ''.

/** Sem grupo (parent_id null), cria um grupo. */
export async function createCategory(name: string, parent_id: string | null) {
  const { data, error } = await supabase
    .from('categories')
    .insert({ name: name.trim(), parent_id })
    .select('id')
    .single()
  return { id: data?.id as string | undefined, error: explain(error, sameCategory) }
}

export async function createLocation(name: string, parent_id: string | null) {
  const { data, error } = await supabase
    .from('locations')
    .insert({ name: name.trim(), parent_id })
    .select('id')
    .single()
  return { id: data?.id as string | undefined, error: explain(error, sameLocation) }
}

export async function updateCategory(id: string, name: string, parent_id: string | null) {
  const { error } = await supabase
    .from('categories')
    .update({ name: name.trim(), parent_id })
    .eq('id', id)
  return explain(error, sameCategory)
}

export async function updateLocation(id: string, name: string, parent_id: string | null) {
  const { error } = await supabase
    .from('locations')
    .update({ name: name.trim(), parent_id })
    .eq('id', id)
  return explain(error, sameLocation)
}

export async function deleteCategory(id: string) {
  const { error } = await supabase.from('categories').delete().eq('id', id)
  return explain(error, '', 'Está em uso. Mude primeiro o material (e as categorias do grupo).')
}

export async function deleteLocation(id: string) {
  const { error } = await supabase.from('locations').delete().eq('id', id)
  return explain(error, '', 'Há material neste local ou locais lá dentro. Mova-os primeiro.')
}
