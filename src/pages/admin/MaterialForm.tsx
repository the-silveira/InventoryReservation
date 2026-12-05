import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeftIcon, ImageIcon } from '../../icons'
import { supabase, useLoad, type Material } from '../../lib'
import { ErrorBox, Loading } from '../../ui'

const BUCKET = 'materials'
const MAX_IMAGE = 5 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

/** Apaga a fotografia do Storage (ignora endereços que não sejam do bucket). */
export async function removeImage(url: string | null) {
  const path = url?.split(`/object/public/${BUCKET}/`)[1]
  if (path) await supabase.storage.from(BUCKET).remove([path])
}

const empty: Omit<Material, 'id'> = {
  code: '',
  name: '',
  description: '',
  category: '',
  location: '',
  total_quantity: 1,
  image_url: null,
  active: true,
}

export default function MaterialForm() {
  const { id } = useParams()
  const { data, error, loading } = useLoad<Material>(
    async () =>
      id
        ? supabase.from('materials').select('*').eq('id', id).maybeSingle()
        : { data: null, error: null },
    [id],
  )

  if (id && loading) return <Loading />
  if (error) return <ErrorBox message={error} />
  if (id && !data) return <p>Material não encontrado.</p>
  return <Fields key={id ?? 'novo'} material={data} />
}

function Fields({ material }: { material: Material | null }) {
  const navigate = useNavigate()
  const [values, setValues] = useState<Omit<Material, 'id'>>(material ?? empty)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState('')

  useEffect(() => {
    if (!file) return setPreview('')
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const photo = preview || values.image_url

  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    // Um ficheiro arrastado ignora o "accept" do campo.
    if (file && !IMAGE_TYPES.includes(file.type)) return setError('Use uma imagem JPG, PNG, WebP ou GIF.')
    if (file && file.size > MAX_IMAGE) return setError('A fotografia não pode passar de 5 MB.')
    setBusy(true)

    let imageUrl = values.image_url
    if (file) {
      const path = `${crypto.randomUUID()}.${file.name.split('.').pop()?.toLowerCase() || 'jpg'}`
      const upload = await supabase.storage.from(BUCKET).upload(path, file)
      if (upload.error) {
        setBusy(false)
        return setError(`Fotografia: ${upload.error.message}`)
      }
      imageUrl = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
    }

    const row = {
      name: values.name.trim(),
      description: values.description.trim(),
      category: values.category.trim(),
      location: values.location.trim(),
      total_quantity: values.total_quantity,
      active: values.active,
      image_url: imageUrl,
      // Sem código, a base de dados atribui o seguinte (MAT-0001, …).
      ...(values.code.trim() ? { code: values.code.trim() } : {}),
    }
    const { error } = material
      ? await supabase.from('materials').update(row).eq('id', material.id).select('id').single()
      : await supabase.from('materials').insert(row).select('id').single()

    if (error) {
      if (file) await removeImage(imageUrl)
      setBusy(false)
      return setError(error.code === '23505' ? 'Já existe material com esse código.' : error.message)
    }
    if (material && material.image_url !== imageUrl) await removeImage(material.image_url)
    navigate('/admin/material')
  }

  return (
    <div className="medium">
      <Link to="/admin/material" className="back">
        <ArrowLeftIcon size={16} /> Material
      </Link>
      <form className="card form" onSubmit={submit}>
        <h1>{material ? 'Editar material' : 'Adicionar material'}</h1>
        <label>
          Nome
          <input
            required
            maxLength={120}
            placeholder="Ex.: Projetor Epson"
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <div className="fields">
          <label>
            Código
            <input
              required={Boolean(material)}
              maxLength={40}
              pattern="[A-Za-z0-9._\-]+"
              title="Letras sem acentos, números, ponto, hífen ou sublinhado"
              placeholder="Automático"
              value={values.code}
              onChange={(e) => set('code', e.target.value)}
            />
          </label>
          <label>
            Unidades
            <input
              type="number"
              required
              min={0}
              value={Number.isNaN(values.total_quantity) ? '' : values.total_quantity}
              onChange={(e) => set('total_quantity', e.target.valueAsNumber)}
            />
          </label>
        </div>
        {material && values.code !== material.code && (
          <p className="alert">Ao mudar o código, as etiquetas QR já impressas deixam de funcionar.</p>
        )}
        <div className="fields">
          <label>
            Categoria
            <input
              placeholder="Ex.: Audiovisual"
              value={values.category}
              onChange={(e) => set('category', e.target.value)}
            />
          </label>
          <label>
            Local de armazenamento
            <input
              placeholder="Ex.: Armário A"
              value={values.location}
              onChange={(e) => set('location', e.target.value)}
            />
          </label>
        </div>
        <label>
          Descrição
          <textarea
            rows={4}
            value={values.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>

        <div className="field">
          <span>
            Fotografia <span className="hint">(opcional, até 5 MB)</span>
          </span>
          <div className="dropzone">
            {photo ? <img src={photo} alt="Fotografia do material" /> : <ImageIcon size={32} />}
            <span>{photo ? 'Clique ou arraste para trocar' : 'Clique ou arraste uma imagem'}</span>
            <input
              // Ao remover, o campo é recriado para esquecer o ficheiro escolhido.
              key={photo ? 'com' : 'sem'}
              type="file"
              aria-label="Fotografia"
              accept={IMAGE_TYPES.join(',')}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          {photo && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                setFile(null)
                set('image_url', null)
              }}
            >
              Remover fotografia
            </button>
          )}
        </div>

        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={values.active}
            onChange={(e) => set('active', e.target.checked)}
          />
          Disponível para reserva
        </label>

        <hr className="divider" />
        <ErrorBox message={error} />
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'A guardar…' : 'Guardar'}
          </button>
          <Link to="/admin/material" className="btn">
            Cancelar
          </Link>
        </div>
      </form>
    </div>
  )
}
