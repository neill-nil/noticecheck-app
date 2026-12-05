import { NavLink, Outlet } from 'react-router-dom'
import { authConfigured, useAuth } from '../auth'
import { useMe } from '../me'

function Account() {
  const { user, ready, signIn, signOut } = useAuth()
  if (!authConfigured || !ready) return null
  if (!user) return <button className="text-sm font-medium underline-offset-4 hover:underline" onClick={() => signIn().catch(() => {})}>Sign in</button>
  return (
    <button className="flex items-center gap-2 text-sm text-muted hover:text-ink" title={`Signed in as ${user.email ?? ''}. Click to sign out.`} onClick={() => signOut()}>
      {user.photoURL
        ? <img src={user.photoURL} alt="" className="h-7 w-7 rounded-full" referrerPolicy="no-referrer" />
        : <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-xs text-paper">{(user.displayName ?? '?')[0]}</span>}
      <span className="hidden md:inline">Sign out</span>
    </button>
  )
}

const link = ({ isActive }: { isActive: boolean }) =>
  `text-sm ${isActive ? 'text-ink font-semibold' : 'text-muted hover:text-ink'}`

export default function Layout() {
  const { me } = useMe()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-rule bg-paper/90 backdrop-blur sticky top-0 z-10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <NavLink to="/" className="font-serif text-xl font-bold tracking-tight">NoticeCheck</NavLink>
          <nav className="flex items-center gap-4 whitespace-nowrap sm:gap-5">
            <NavLink to="/check" className={link}><span className="sm:hidden">Check</span><span className="hidden sm:inline">New check</span></NavLink>
            <NavLink to="/demo" className={link}><span className="sm:hidden">Cases</span><span className="hidden sm:inline">Court cases</span></NavLink>
            <NavLink to="/about" className={link}><span className="sm:hidden">About</span><span className="hidden sm:inline">How it works</span></NavLink>
            {me?.is_admin && <NavLink to="/dashboard" className={link}><span className="sm:hidden">Stats</span><span className="hidden sm:inline">Dashboard</span></NavLink>}
            <Account />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-4 py-5 text-xs text-muted">
          NoticeCheck checks procedure only, never whether tax is owed. It is a research prototype and not legal
          advice. Case material: Indian High Court judgments (eCourts, CC-BY-4.0).
        </div>
      </footer>
    </div>
  )
}
