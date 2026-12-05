import { useTitle } from '../title'
import { useEffect, useRef, useState } from 'react'
import { api, streamCheck, type CaseRecord, type CheckResult, type Sample, type Step, type View } from '../api'
import FactsForm, { emptyRecord } from '../components/FactsForm'
import Progress from '../components/Progress'
import Report from '../components/Report'
import SignInCard from '../components/SignIn'
import { useAuth } from '../auth'
import { useMe } from '../me'

type Stage = 'documents' | 'facts' | 'running' | 'report'
const today = () => new Date().toISOString().slice(0, 10)

function StepBar({ stage }: { stage: Stage }) {
  const names: [Stage, string][] = [['documents', '1 · Documents'], ['facts', '2 · Confirm the facts'], ['running', '3 · Check'], ['report', '4 · Report']]
  const at = names.findIndex(([s]) => s === stage)
  return (
    <ol className="flex flex-wrap gap-4 border-b border-rule pb-3 text-sm">
      {names.map(([s, n], i) => <li key={s} className={i === at ? 'font-semibold' : i < at ? 'text-ok' : 'text-muted'}>{n}</li>)}
    </ol>
  )
}

export default function NewCheck() {
  useTitle('Check a notice')
  const { user, ready } = useAuth()
  const { me, refresh } = useMe()
  const [stage, setStage] = useState<Stage>('documents')
  const [files, setFiles] = useState<File[]>([])
  const [text, setText] = useState('')
  const [samples, setSamples] = useState<Sample[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [record, setRecord] = useState<CaseRecord>(emptyRecord())
  const [view, setView] = useState<View>('notice_only')
  const [unverified, setUnverified] = useState<string[]>([])
  const [asOf, setAsOf] = useState(today())
  const [steps, setSteps] = useState<Step[]>([])
  const [result, setResult] = useState<CheckResult | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => { api.samples().then(setSamples).catch(() => {}) }, [])
  useEffect(() => () => abort.current?.abort(), [])

  async function read() {
    setBusy(true); setError(null)
    try {
      const x = await api.extract(files, text)
      setRecord(x.record); setView(x.view); setUnverified(x.unverified); setStage('facts')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false); refresh() }
  }

  async function run() {
    setError(null); setSteps([]); setStage('running')
    abort.current = new AbortController()
    const clean = { ...record, document_contents: record.document_contents.filter((c) => c.quote.trim()) }
    try {
      const r = await streamCheck({ record: clean, view, as_of_date: asOf }, (s) => setSteps((p) => [...p, s]), abort.current.signal)
      setResult(r); setStage('report')
    } catch (e) { setError((e as Error).message); setStage('facts') } finally { refresh() }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-serif text-3xl font-bold">Check a notice</h1>
      <p className="mt-1 text-muted">Upload the papers you have, confirm the facts, and get a section-by-section report.</p>
      {ready && !user ? <div className="mt-6"><SignInCard what="check a notice" /></div> : <>
      <div className="mt-6"><StepBar stage={stage} /></div>
      {me && (
        <p className="mt-2 text-xs text-muted">
          Today: {me.limits.extract.left} of {me.limits.extract.limit} document reads and {me.limits.check.left} of {me.limits.check.limit} checks left.
        </p>
      )}
      {error && <div className="mt-4 rounded border border-defect bg-defect-soft p-3 text-sm text-defect">{error}</div>}

      {stage === 'documents' && (
        <div className="mt-6 space-y-6">
          <div className="rounded-md border border-dashed border-ink/30 bg-sheet p-6 text-center">
            <p className="font-medium">The show cause notice with its DRC-01, your reply, hearing notices, and the order with its DRC-07</p>
            <p className="mt-1 text-sm text-muted">PDF with selectable text, or .txt · up to 6 files, 5 MB each</p>
            <label className="btn-quiet mt-4 cursor-pointer">
              Choose files
              <input type="file" multiple accept=".pdf,.txt" className="hidden" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            </label>
            {files.length > 0 && <ul className="mt-3 text-sm">{files.map((f) => <li key={f.name}>{f.name}</li>)}</ul>}
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <label className="label" htmlFor="paste">Or paste the text</label>
              <div className="flex gap-3 text-sm">
                {samples.map((s) => (
                  <button key={s.id} className="text-muted underline hover:text-ink" onClick={() => { setText(s.text); setFiles([]) }}>
                    Sample: {s.title.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
            <textarea id="paste" className="field mt-2 min-h-56 font-serif" value={text} onChange={(e) => setText(e.target.value)}
              placeholder="Paste the notice, reply and order here…" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn" disabled={busy || (!files.length && !text.trim())} onClick={read}>
              {busy ? 'Reading your documents…' : 'Read my documents'}
            </button>
            <button className="text-sm text-muted underline hover:text-ink" onClick={() => setStage('facts')}>Fill in the facts by hand instead</button>
          </div>
          <p className="text-xs text-muted">
            Your documents are sent to Google's Gemini API to be read (free tier: Google may use them to improve its
            models), so leave out anything you would not share. The site keeps no copy of your documents; the model's
            answers are cached for 24 hours so a repeated check is instant, and only usage numbers are logged.
          </p>
        </div>
      )}

      {stage === 'facts' && (
        <div className="mt-6">
          <p className="text-sm text-muted">
            We read these facts from your documents. Check each one, answer what the documents don't say, then run the check.
          </p>
          <FactsForm record={record} setRecord={setRecord} view={view} setView={setView} unverified={unverified} />
          <div className="mt-6 flex flex-wrap items-end gap-4">
            <label className="text-sm">
              <span className="label block">Check as of</span>
              <input type="date" className="field mt-1" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
            </label>
            <button className="btn" onClick={run}>Run the check</button>
            <button className="btn-quiet" onClick={() => setStage('documents')}>Back</button>
          </div>
        </div>
      )}

      {stage === 'running' && (
        <div className="mt-6">
          <p className="mb-3 text-sm text-muted">Running the checks, usually 10 to 30 seconds.</p>
          <Progress steps={steps} running />
        </div>
      )}

      {stage === 'report' && result && (
        <div className="mt-6">
          <Report result={result} />
          <details className="mt-6">
            <summary className="cursor-pointer text-sm text-muted">Show the {steps.length} steps the checker took</summary>
            <div className="mt-2"><Progress steps={steps} running={false} /></div>
          </details>
          <div className="mt-6 flex gap-3">
            <button className="btn-quiet" onClick={() => setStage('facts')}>Change the facts</button>
            <button className="btn-quiet" onClick={() => { setStage('documents'); setResult(null); setRecord(emptyRecord()); setText(''); setFiles([]) }}>New check</button>
          </div>
        </div>
      )}
      </>}
    </div>
  )
}
