import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './lib'

type Auth = {
  loading: boolean
  session: Session | null
  /** null sem sessão, ou se o utilizador não tiver conta nesta aplicação. */
  profile: Profile | null
  isActive: boolean
  isAdmin: boolean
  hasGarrafeira: boolean
}

const AuthContext = createContext<Auth>({
  loading: true,
  session: null,
  profile: null,
  isActive: false,
  isAdmin: false,
  hasGarrafeira: false,
})

export const useAuth = () => useContext(AuthContext)

// Só controla o que se mostra: quem manda são as permissões na base de dados.
export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = ainda a ler a sessão guardada
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null } | null>(null)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  useEffect(() => {
    if (!userId) {
      setLoaded(null)
      return
    }
    supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => setLoaded({ userId, profile: data as Profile | null }))
  }, [userId])

  const ready = loaded !== null && loaded.userId === userId
  const profile = ready ? loaded.profile : null
  const isActive = profile?.active === true

  return (
    <AuthContext.Provider
      value={{
        loading: session === undefined || (Boolean(userId) && !ready),
        session: session ?? null,
        profile,
        isActive,
        isAdmin: isActive && profile?.role === 'admin',
        hasGarrafeira: isActive && (profile?.role === 'admin' || profile?.garrafeira === true),
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
