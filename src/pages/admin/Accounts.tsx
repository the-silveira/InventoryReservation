import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { PlusIcon } from '../../icons'
import {
  callAccounts,
  MIN_PASSWORD,
  randomPassword,
  roleLabel,
  supabase,
  useLoad,
  type Profile,
} from '../../lib'
import { ErrorBox, Loading } from '../../ui'

/** Dados a entregar à pessoa; só se mostram uma vez. */
type Credentials = { name: string; email: string; password: string }

export default function Accounts() {
  const { profile: me } = useAuth()
  const [creating, setCreating] = useState(false)
  const [credentials, setCredentials] = useState<Credentials | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const list = useLoad<Profile[]>(
    () => supabase.from('profiles').select('*').order('name'),
    [],
  )

  async function newPassword(p: Profile) {
    if (!window.confirm(`Definir uma nova palavra-passe para ${p.name}? A atual deixa de funcionar.`))
      return
    const password = randomPassword()
    setBusy(p.user_id)
    setError('')
    setCredentials(null)
    const message = await callAccounts({ action: 'password', user_id: p.user_id, password })
    setBusy('')
    if (message) setError(message)
    else setCredentials({ name: p.name, email: p.email, password })
  }

  async function setActive(p: Profile, active: boolean) {
    if (!active && !window.confirm(`Desativar a conta de ${p.name}?`)) return
    setBusy(p.user_id)
    setError('')
    const { error } = await supabase.rpc('admin_set_active', {
      p_user_id: p.user_id,
      p_active: active,
    })
    setBusy('')
    if (error) setError(error.message)
    else list.reload()
  }

  async function setGarrafeira(p: Profile, garrafeira: boolean) {
    setBusy(p.user_id)
    setError('')
    const { error } = await supabase.rpc('admin_set_garrafeira', {
      p_user_id: p.user_id,
      p_garrafeira: garrafeira,
    })
    setBusy('')
    if (error) setError(error.message)
    else list.reload()
  }

  return (
    <>
      <div className="page-head">
        <h1>Contas</h1>
        {!creating && (
          <button
            className="btn btn-primary"
            onClick={() => {
              setCreating(true)
              setCredentials(null)
            }}
          >
            <PlusIcon /> Criar conta
          </button>
        )}
      </div>

      {credentials && <CredentialsBox credentials={credentials} onClose={() => setCredentials(null)} />}

      {creating && (
        <NewAccount
          onCancel={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false)
            setCredentials(c)
            list.reload()
          }}
        />
      )}

      <div className="alerts">
        <ErrorBox message={list.error || error} />
      </div>
      {list.loading && !list.data && <Loading />}

      <ul className="list">
        {list.data?.map((p) => (
          <li key={p.user_id} className="card account-row">
            <span className="avatar" aria-hidden="true">
              {p.name.trim()[0]?.toUpperCase()}
            </span>
            <div className="account-info">
              <strong>
                {p.name}
                {p.user_id === me?.user_id && <span className="hint"> (você)</span>}
              </strong>
              <span className="muted">
                {p.email}
                {p.phone && (
                  <>
                    {' · '}
                    <span className="nowrap">{p.phone}</span>
                  </>
                )}
              </span>
              <span className="row">
                <span className={p.role === 'admin' ? 'badge badge-approved' : 'badge'}>
                  {roleLabel[p.role]}
                </span>
                {p.role === 'user' && p.garrafeira && <span className="badge badge-cellar">Garrafeira</span>}
                {!p.active && <span className="badge badge-rejected">Desativada</span>}
              </span>
            </div>
            {p.user_id !== me?.user_id && (
              <div className="row">
                {p.role === 'user' && (
                  <button
                    className="btn btn-sm"
                    disabled={busy === p.user_id}
                    aria-pressed={p.garrafeira}
                    onClick={() => setGarrafeira(p, !p.garrafeira)}
                  >
                    {p.garrafeira ? 'Tirar acesso à garrafeira' : 'Dar acesso à garrafeira'}
                  </button>
                )}
                <button
                  className="btn btn-sm"
                  disabled={busy === p.user_id}
                  onClick={() => newPassword(p)}
                >
                  Nova palavra-passe
                </button>
                <button
                  className={p.active ? 'btn btn-sm btn-danger' : 'btn btn-sm'}
                  disabled={busy === p.user_id}
                  onClick={() => setActive(p, !p.active)}
                >
                  {p.active ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

function NewAccount({
  onCancel,
  onCreated,
}: {
  onCancel: () => void
  onCreated: (credentials: Credentials) => void
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState<Profile['role']>('user')
  const [password, setPassword] = useState(randomPassword)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const message = await callAccounts({ action: 'create', name, email, phone, role, password })
    setBusy(false)
    if (message) setError(message)
    else onCreated({ name, email: email.trim().toLowerCase(), password })
  }

  return (
    <form className="card form spaced-below" onSubmit={submit}>
      <h2>Nova conta</h2>
      <div className="fields">
        <label>
          Nome
          <input
            required
            autoFocus
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Email
          <input
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          <span>
            Telefone <span className="hint">(opcional)</span>
          </span>
          <input type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label>
          Tipo de conta
          <select value={role} onChange={(e) => setRole(e.target.value as Profile['role'])}>
            <option value="user">Utilizador</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
      </div>
      <div className="field">
        <label htmlFor="password">Palavra-passe temporária</label>
        <div className="row">
          <input
            id="password"
            className="mono grow"
            required
            minLength={MIN_PASSWORD}
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="btn" onClick={() => setPassword(randomPassword())}>
            Gerar outra
          </button>
        </div>
      </div>
      <ErrorBox message={error} />
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'A criar…' : 'Criar conta'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

function CredentialsBox({
  credentials: c,
  onClose,
}: {
  credentials: Credentials
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="card credentials" role="status">
      <h2>Dados de acesso de {c.name}</h2>
      <p>Entregue-os à pessoa agora: a palavra-passe não volta a ser mostrada.</p>
      <dl>
        <dt>Email</dt>
        <dd>{c.email}</dd>
        <dt>Palavra-passe</dt>
        <dd className="mono">{c.password}</dd>
      </dl>
      <div className="row">
        <button
          className="btn btn-primary btn-sm"
          onClick={() =>
            navigator.clipboard
              ?.writeText(`Email: ${c.email}\nPalavra-passe: ${c.password}`)
              .then(() => setCopied(true))
          }
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
        <button className="btn btn-sm" onClick={onClose}>
          Fechar
        </button>
      </div>
    </div>
  )
}
