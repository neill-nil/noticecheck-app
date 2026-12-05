// The signed-in user as the backend sees them: admin flag and today's remaining checks.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, type Me } from './api'
import { useAuth } from './auth'

type MeState = { me: Me | null; refresh: () => void }
export const MeContext = createContext<MeState>({ me: null, refresh: () => {} })

export function MeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [me, setMe] = useState<Me | null>(null)
  const refresh = useCallback(() => {
    if (!user) { setMe(null); return }
    api.me().then(setMe).catch(() => setMe(null))
  }, [user])
  useEffect(refresh, [refresh])
  return <MeContext.Provider value={{ me, refresh }}>{children}</MeContext.Provider>
}

export const useMe = () => useContext(MeContext)
