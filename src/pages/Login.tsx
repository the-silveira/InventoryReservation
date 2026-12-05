import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import { TagMark } from '../icons'
import { supabase } from '../lib'
import { ErrorBox, Loading } from '../ui'

export default function LoginPage() {
  const { loading, session, isAdmin } = useAuth()
  const from = (useLocation().state as { from?: string } | null)?.from

  if (loading) return <Loading />
  // Já com sessão: voltar para onde se vinha.
  if (session) return <Navigate to={from ?? (isAdmin ? '/admin' : '/')} replace />

  return <LoginForm title="Entrar" subtitle="Use a conta que o administrador lhe criou." />
}

export function LoginForm({ title, subtitle }: { title: string; subtitle: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    // Com sucesso, este formulário desaparece sozinho.
    if (error) {
      setError(
        error.message === 'Invalid login credentials'
          ? 'Email ou palavra-passe errados.'
          : error.message,
      )
      setBusy(false)
    }
  }

  return (
    <form className="card form narrow login" onSubmit={submit}>
      <div className="login-mark">
        <TagMark />
      </div>
      <h1>{title}</h1>
      <p className="muted">{subtitle}</p>
      <label>
        Email
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label>
        Palavra-passe
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <ErrorBox message={error} />
      <button className="btn btn-primary btn-block" disabled={busy}>
        {busy ? 'A entrar…' : 'Entrar'}
      </button>
      <p className="muted">Sem conta ou palavra-passe esquecida? Fale com o administrador.</p>
    </form>
  )
}
