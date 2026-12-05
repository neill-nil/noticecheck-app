// Google sign-in through Firebase. The browser gets an ID token (a short-lived JWT signed by Google) and
// sends it with every API call; the backend checks the signature itself (backend/app/auth.py).
import { initializeApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}
export const authConfigured = Boolean(config.apiKey && config.projectId)
const auth = authConfigured ? getAuth(initializeApp(config)) : null

/** The current user's ID token, refreshed by Firebase when it is close to expiry (tokens last an hour). */
export async function idToken(): Promise<string | null> {
  return auth?.currentUser ? auth.currentUser.getIdToken() : null
}

type AuthState = { user: User | null; ready: boolean; signIn: () => Promise<void>; signOut: () => Promise<void> }
export const AuthContext = createContext<AuthState>({ user: null, ready: false, signIn: async () => {}, signOut: async () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(!auth)
  useEffect(() => (auth ? onAuthStateChanged(auth, (u) => { setUser(u); setReady(true) }) : undefined), [])
  const value: AuthState = {
    user, ready,
    signIn: async () => { if (auth) await signInWithPopup(auth, new GoogleAuthProvider()) },
    signOut: async () => { if (auth) await signOut(auth) },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
