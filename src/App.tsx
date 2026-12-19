import { HashRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { DraftProvider, useDraft } from './draft'
import { BagIcon, GlassIcon, GridIcon, ListIcon, SlidersIcon, TagMark, UserIcon } from './icons'
import { configured } from './lib'
import Catalog from './pages/Catalog'
import Garrafeira from './pages/Garrafeira'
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
  const { loading, session, profile, isActive, isAdmin, hasGarrafeira } = useAuth()
  const { count } = useDraft()
  const initial = (profile?.name || session?.user.email || '?').trim()[0].toUpperCase()

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <TagMark />
          Reservas de Material
        </Link>
        <nav>
          <NavLink to="/" end>
            Catálogo
          </NavLink>
          {hasGarrafeira && <NavLink to="/garrafeira">Garrafeira</NavLink>}
          {isActive && <NavLink to="/pedidos">Os meus pedidos</NavLink>}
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

/** No telemóvel a navegação fica em baixo, ao alcance do polegar. */
function BottomNav() {
  const { loading, session, isActive, isAdmin, hasGarrafeira } = useAuth()
  const { count } = useDraft()
  if (loading) return null

  return (
    <nav className="bottom-nav no-print" aria-label="Principal">
      <NavLink to="/" end>
        <GridIcon size={22} />
        Catálogo
      </NavLink>
      {isActive && (
        <NavLink to="/reserva">
          <BagIcon size={22} />
          Reserva
          {count > 0 && <b>{count}</b>}
        </NavLink>
      )}
      {hasGarrafeira && (
        <NavLink to="/garrafeira">
          <GlassIcon size={22} />
          Garrafeira
        </NavLink>
      )}
      {isActive && (
        <NavLink to="/pedidos">
          <ListIcon size={22} />
          Pedidos
        </NavLink>
      )}
      {isAdmin && (
        <NavLink to="/admin">
          <SlidersIcon size={22} />
          Backoffice
        </NavLink>
      )}
      <NavLink to={session ? '/conta' : '/entrar'}>
        <UserIcon size={22} />
        {session ? 'Conta' : 'Entrar'}
      </NavLink>
    </nav>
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
              <Route path="/garrafeira" element={<Garrafeira />} />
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
          <BottomNav />
        </HashRouter>
      </DraftProvider>
    </AuthProvider>
  )
}
