import { useState } from 'react'
import { authConfigured, useAuth } from '../auth'

/** Shown where a feature needs sign-in. */
export default function SignInCard({ what }: { what: string }) {
  const { signIn } = useAuth()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="rounded-md border border-rule bg-sheet p-6">
      <div className="font-serif text-lg font-semibold">Sign in to {what}</div>
      <p className="mt-1 text-sm text-muted">
        Free, with Google. Each account gets 10 checks a day, which keeps the service free to run.
      </p>
      {authConfigured ? (
        <button className="btn mt-4" onClick={() => signIn().catch((e) => setError(e.message))}>Sign in with Google</button>
      ) : (
        <p className="mt-4 text-sm text-defect">Sign-in is not configured on this copy of the site.</p>
      )}
      {error && <p className="mt-2 text-sm text-defect">{error}</p>}
    </div>
  )
}
