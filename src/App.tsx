import { HashRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { DraftProvider, useDraft } from './draft'
import { BagIcon, TagMark } from './icons'
import { configured } from './lib'
import Catalog from './pages/Catalog'
import MaterialPage from './pages/MaterialPage'
import Account from './pages/Account'
import LoginPage from './pages/Login'
import MyReservations from './pages/MyReservations'
import NewReservation from './pages/NewReservation'
import Accounts from './pages/admin/Accounts'
import AdminLayout from './pages/admin/AdminLayout'
import Materials from './pages/admin/Materials'
import MaterialForm from './pages/admin/MaterialForm'
import Organize from './pages/admin/Organize'
import QrCodes from './pages/admin/QrCodes'
import ReservationDetail from './pages/admin/ReservationDetail'
import Reservations from './pages/admin/Reservations'

function Setup() {
  return (
    <main className="container narrow">
      <div className="card">
        <h1>Falta ligar ao Supabase</h1>
        <p>
          Copie <code>.env.example</code> para <code>.env</code>, preencha{' '}
          <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> e reinicie o
          servidor. Os passos completos estão no <code>README.md</code>.
        </p>
      </div>
    </main>
  )
}

function Header() {
  const { loading, session, profile, isActive, isAdmin } = useAuth()
  const { count } = useDraft()
  const initial = (profile?.name || session?.user.email || '?').trim()[0].toUpperCase()

  return (
    <header className={session ? 'topbar signed-in' : 'topbar'}>
      <div className="topbar-inner">
        <Link to="/" className="brand" aria-label="Reservas de Material">
          <TagMark />
          <span className="brand-name">
            Reservas<span className="brand-long"> de Material</span>
          </span>
        </Link>
        <nav>
          <NavLink to="/" end className="nav-catalog">
            Catálogo
          </NavLink>
          {isActive && (
            <NavLink to="/pedidos">
              <span className="brand-long">Os meus </span>
              <span className="capitalize">pedidos</span>
            </NavLink>
          )}
          {isAdmin && <NavLink to="/admin">Backoffice</NavLink>}
          {isActive && count > 0 && (
            <NavLink
              to="/reserva"
              className="cart-link"
              aria-label={`Reserva em preparação: ${count}`}
              title="Reserva em preparação"
            >
              <BagIcon size={20} />
              <span>{count}</span>
            </NavLink>
          )}
          {session ? (
            <NavLink to="/conta" className="avatar" aria-label="A minha conta" title="A minha conta">
              {initial}
            </NavLink>
          ) : (
            !loading && <NavLink to="/entrar">Entrar</NavLink>
          )}
        </nav>
      </div>
    </header>
  )
}

export default function App() {
  if (!configured) return <Setup />
  return (
    <AuthProvider>
      <DraftProvider>
        <HashRouter>
          <Header />
          <main className="container">
            <Routes>
              <Route path="/" element={<Catalog />} />
              <Route path="/material/:code" element={<MaterialPage />} />
              <Route path="/entrar" element={<LoginPage />} />
              <Route path="/reserva" element={<NewReservation />} />
              <Route path="/pedidos" element={<MyReservations />} />
              <Route path="/conta" element={<Account />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<Reservations />} />
                <Route path="reservas/:id" element={<ReservationDetail />} />
                <Route path="material" element={<Materials />} />
                <Route path="material/organizacao" element={<Organize />} />
                <Route path="material/novo" element={<MaterialForm key="novo" />} />
                <Route path="material/:id" element={<MaterialForm />} />
                <Route path="qr" element={<QrCodes />} />
                <Route path="contas" element={<Accounts />} />
              </Route>
              <Route path="*" element={<p>Página não encontrada.</p>} />
            </Routes>
          </main>
        </HashRouter>
      </DraftProvider>
    </AuthProvider>
  )
}
