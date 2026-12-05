import { useTitle } from '../title'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, streamCheck, type CheckResult, type DemoCase as Demo, type Step } from '../api'
import Progress from '../components/Progress'
import Report from '../components/Report'
import { useAuth } from '../auth'
import { useMe } from '../me'
import { COURT_FINDING, DEFECTS, EVENT_TYPES } from '../labels'

export default function DemoCase() {
  const { id = '' } = useParams()
  const { user, signIn } = useAuth()
  const { refresh } = useMe()
  const [demo, setDemo] = useState<Demo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState<CheckResult | null>(null)
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useTitle(demo ? `${demo.case_no} (${demo.court} HC)` : 'Court case')

  useEffect(() => { api.demo(id).then(setDemo).catch((e) => setError(e.message)) }, [id])
  useEffect(() => () => abort.current?.abort(), [])

  if (!demo) return <p className={error ? 'text-defect' : 'text-muted'}>{error ?? 'Loading…'}</p>

  const court = Object.fromEntries(demo.court_findings.map((f) => [f.type, f.finding]))
  const recorded: CheckResult = { ...demo.recorded_run.output, id: demo.id, model: 'gemini-3.5-flash-lite' }
  const input = demo.inputs.full_record

  async function runLive() {
    setRunning(true); setSteps([]); setLive(null); setError(null)
    abort.current = new AbortController()
    try {
      setLive(await streamCheck({ record: input.record, view: 'full_record', as_of_date: input.as_of_date },
        (s) => setSteps((p) => [...p, s]), abort.current.signal))
    } catch (e) { setError((e as Error).message) } finally { setRunning(false); refresh() }
  }

  return (
    <div>
      <Link to="/demo" className="text-sm text-muted hover:text-ink">← All cases</Link>
      <div className="mt-2 label">{demo.court} High Court · decided {demo.decision_date}</div>
      <h1 className="font-serif text-3xl font-bold">{demo.case_no}</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Facts reconstructed from the judgment, as of {input.as_of_date}. NoticeCheck saw only these facts, never the court's
        findings or the outcome.
      </p>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-serif text-2xl font-semibold">{live ? 'Live run' : 'NoticeCheck report'}</h2>
            <span className="text-xs text-muted">{live ? `just now, ${live.model}` : 'recorded during our evaluation'}</span>
            {user
              ? <button className="btn ml-auto" disabled={running} onClick={runLive}>{running ? 'Running…' : 'Run it live now'}</button>
              : <button className="btn-quiet ml-auto" onClick={() => signIn().catch(() => {})}>Sign in to run it live</button>}
          </div>
          {error && <div className="mt-4 rounded border border-defect bg-defect-soft p-3 text-sm text-defect">{error}</div>}
          {(running || steps.length > 0) && <div className="mt-4"><Progress steps={steps} running={running} /></div>}
          <div className="mt-4"><Report result={live ?? recorded} court={court} /></div>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-md border border-rule bg-sheet p-4">
            <div className="label">What the court found</div>
            <ul className="mt-3 space-y-4">
              {demo.court_findings.map((f, i) => (
                <li key={i}>
                  <div className="text-sm font-semibold">{DEFECTS[f.type]?.title ?? f.type}</div>
                  <div className={`text-xs ${f.finding === 'defect_found' ? 'text-defect' : 'text-muted'}`}>{COURT_FINDING[f.finding]}</div>
                  <blockquote className="mt-1 border-l-2 border-rule pl-2 font-serif text-sm text-ink/80">“{f.quote}”{f.para ? ` (para ${f.para})` : ''}</blockquote>
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-rule pt-3 text-sm">
              <span className="label">Outcome</span>
              <p className="mt-1">Petition {demo.outcome.disposition.replace('_', ' ')}{demo.outcome.remanded ? ', sent back to the officer' : ''}.</p>
            </div>
          </section>
          <details className="rounded-md border border-rule bg-sheet p-4">
            <summary className="cursor-pointer label">Facts the checker saw</summary>
            <ul className="mt-3 space-y-2 text-sm">
              {input.record.events.map((e, i) => (
                <li key={i}><span className="text-muted">{e.date ?? 'undated'}</span> · {EVENT_TYPES[e.type] ?? e.type}</li>
              ))}
            </ul>
          </details>
        </aside>
      </div>
    </div>
  )
}
