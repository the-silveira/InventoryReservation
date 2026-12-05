import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { MIN_PASSWORD, roleLabel, supabase } from '../lib'
import { ErrorBox, Loading } from '../ui'

export default function Account() {
  const { loading, session, profile } = useAuth()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  if (loading) return <Loading />
  if (!session) return <Navigate to="/entrar" replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)
    if (password !== repeat) return setError('As duas palavras-passe não são iguais.')
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setError(error.message)
    setPassword('')
    setRepeat('')
    setDone(true)
  }

  return (
    <div className="narrow">
      <div className="page-head">
        <h1>A minha conta</h1>
        <button className="btn btn-sm" onClick={() => supabase.auth.signOut()}>
          Sair
        </button>
      </div>

      <div className="card">
        {profile ? (
          <>
            <strong>{profile.name}</strong>
            <br />
            <span className="muted">
              {profile.email}
              {profile.phone && (
                <>
                  {' · '}
                  <span className="nowrap">{profile.phone}</span>
                </>
              )}
            </span>
            <br />
            <span className="badge">{roleLabel[profile.role]}</span>
            {!profile.active && <span className="badge badge-rejected">Desativada</span>}
          </>
        ) : (
          <p>O utilizador {session.user.email} não tem conta neste site. Fale com o administrador.</p>
        )}
      </div>

      <form className="card form spaced" onSubmit={submit}>
        <h2>Mudar palavra-passe</h2>
        <label>
          Nova palavra-passe
          <input
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          Repetir
          <input
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
          />
        </label>
        <ErrorBox message={error} />
        {done && (
          <p className="alert alert-ok" role="status">
            Palavra-passe alterada.
          </p>
        )}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'A guardar…' : 'Guardar'}
        </button>
      </form>
    </div>
  )
}
