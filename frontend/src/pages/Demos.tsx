import { useTitle } from '../title'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type DemoSummary } from '../api'
import { DEFECTS } from '../labels'

export default function Demos() {
  useTitle('Court cases')
  const [cases, setCases] = useState<DemoSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { api.demos().then(setCases).catch((e) => setError(e.message)) }, [])

  return (
    <div>
      <h1 className="font-serif text-3xl font-bold">Real High Court cases</h1>
      <p className="mt-2 max-w-3xl text-muted">
        Each case is a GST proceeding reconstructed from a High Court judgment, from our test set (never used to build the
        system). Open one to see NoticeCheck's report next to what the court actually found, or run it live.
      </p>
      {error && <p className="mt-4 text-defect">{error}</p>}
      {!cases && !error && <p className="mt-6 text-muted">Loading…</p>}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {cases?.map((c) => (
          <Link key={c.id} to={`/demo/${c.id}`} className="rounded-md border border-rule bg-sheet p-5 hover:border-ink">
            <div className="label">{c.court} High Court · {c.decision_date}</div>
            <div className="mt-1 font-serif text-lg font-semibold">{c.case_no}</div>
            <div className="mt-3 text-sm">
              <span className="text-muted">The court found: </span>
              {c.court_found.map((t) => DEFECTS[t]?.title ?? t).join(', ')}
            </div>
            <div className="mt-1 text-sm text-muted">Petition {c.disposition.replace('_', ' ')}</div>
          </Link>
        ))}
      </div>
    </div>
  )
}
