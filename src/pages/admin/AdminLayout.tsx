import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../auth'
import { Empty, Loading } from '../../ui'
import { LoginForm } from '../Login'

export default function AdminLayout() {
  const { loading, session, isAdmin } = useAuth()
  const inDetail = useLocation().pathname.startsWith('/admin/reservas/')

  if (loading) return <Loading />
  if (!session) {
    return <LoginForm title="Backoffice" subtitle="Acesso reservado a quem gere o material." />
  }
  if (!isAdmin) {
    return (
      <Empty title="Sem acesso ao backoffice">
        A conta {session.user.email} não é de administrador. <Link to="/">Ver o catálogo</Link>
      </Empty>
    )
  }

  return (
    <>
      <nav className="tabs admin-bar no-print" aria-label="Backoffice">
        <NavLink to="/admin" end className={inDetail ? 'active' : undefined}>
          Reservas
        </NavLink>
        <NavLink to="/admin/material">Material</NavLink>
        <NavLink to="/admin/qr">Códigos QR</NavLink>
        <NavLink to="/admin/contas">Contas</NavLink>
      </nav>
      <Outlet />
    </>
  )
}
