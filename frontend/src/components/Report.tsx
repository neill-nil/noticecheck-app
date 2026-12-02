import { useState } from 'react'
import type { CheckResult, Evidence, Finding } from '../api'
import { COURT_FINDING, DEFECTS, HANDOFF, ORDER_STAGE, VERDICTS, plainMissing, type Verdict } from '../labels'

export function VerdictPill({ verdict }: { verdict: Verdict }) {
  const v = VERDICTS[verdict]
  return <span className={`rounded px-2 py-0.5 text-xs font-semibold ${v.text} ${v.bg}`}>{v.label}</span>
}

function EvidenceItem({ e }: { e: Evidence }) {
  const [open, setOpen] = useState(e.source === 'record')
  const label = e.source === 'record' ? 'From the documents' : e.source === 'statute' ? `Law · ${e.ref}` : `High Court ruling · ${e.ref}`
  return (
    <div className="text-sm">
      <button className="label hover:text-ink" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} {label}</button>
      {open && <blockquote className="mt-1 border-l-2 border-rule pl-3 font-serif text-[0.95rem] leading-relaxed text-ink/90">“{e.quote}”</blockquote>}
    </div>
  )
}

function FindingCard({ f, court }: { f: Finding; court?: string }) {
  const d = DEFECTS[f.type] ?? { title: f.type, plain: '' }
  const v = VERDICTS[f.verdict]
  const evidence = f.evidence.filter((e, i, all) => all.findIndex((x) => x.source === e.source && x.quote === e.quote) === i)
  return (
    <article className={`rounded-md border border-rule border-l-4 ${v.border} bg-sheet p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-serif text-lg font-semibold">{d.title}</h3>
        <VerdictPill verdict={f.verdict} />
        {f.provision && <span className="text-xs text-muted">{f.provision}</span>}
        {court && <span className="ml-auto rounded border border-ink/20 px-2 py-0.5 text-xs">{COURT_FINDING[court] ?? court}</span>}
      </div>
      <p className="mt-1 text-sm text-muted">{d.plain}</p>
      {f.note && <p className="mt-2 text-sm italic text-muted">{f.note}</p>}
      {evidence.length > 0 && <div className="mt-3 space-y-2">{evidence.map((e, i) => <EvidenceItem key={i} e={e} />)}</div>}
      {f.verdict === 'cant_tell' && f.missing_facts.length > 0 && (
        <div className="mt-3 text-sm">
          <span className="label">Needs</span>
          <ul className="mt-1 list-disc pl-5 text-ink/80">{f.missing_facts.map((m, i) => <li key={i}>{plainMissing(m)}</li>)}</ul>
        </div>
      )}
    </article>
  )
}

function Group({ title, items, court, collapsed = false }: { title: string; items: Finding[]; court?: Record<string, string>; collapsed?: boolean }) {
  const [open, setOpen] = useState(!collapsed)
  if (!items.length) return null
  return (
    <section className="mt-6">
      <button onClick={() => setOpen(!open)} className="flex w-full items-baseline gap-2 border-b border-rule pb-1 text-left">
        <h2 className="font-serif text-xl font-semibold">{title}</h2>
        <span className="text-sm text-muted">{items.length}</span>
        <span className="ml-auto text-xs text-muted">{open ? 'hide' : 'show'}</span>
      </button>
      {open && <div className="mt-3 space-y-3">{items.map((f) => <FindingCard key={f.type} f={f} court={court?.[f.type]} />)}</div>}
    </section>
  )
}

/** The report: hand-off decision first, then findings grouped by verdict. `court` maps a defect type to
 *  the court's finding, for the demo pages. */
export default function Report({ result, court }: { result: CheckResult; court?: Record<string, string> }) {
  const noticeStage = result.view === 'notice_only'
  const later = noticeStage ? result.findings.filter((f) => ORDER_STAGE.has(f.type) && f.verdict === 'cant_tell') : []
  const rest = result.findings.filter((f) => !later.includes(f))
  const by = (v: Verdict) => rest.filter((f) => f.verdict === v)
  const counts = (['defect', 'contested', 'cant_tell', 'no_defect'] as Verdict[]).map((v) => [v, by(v).length] as const)
  const { escalate, reasons } = result.handoff

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {counts.map(([v, n]) => (
          <span key={v} className={`rounded px-3 py-1 text-sm ${VERDICTS[v].bg} ${VERDICTS[v].text}`}>
            <b>{n}</b> {VERDICTS[v].label.toLowerCase()}
          </span>
        ))}
      </div>

      <div className={`mt-4 rounded-md border p-4 ${escalate ? 'border-contested bg-contested-soft' : 'border-rule bg-sheet'}`}>
        <div className="label">{escalate ? 'Hand this to a professional' : 'No hand-off needed'}</div>
        {escalate ? (
          <ul className="mt-1 list-disc pl-5 text-sm">{reasons.map((r) => <li key={r}>{HANDOFF[r] ?? r}</li>)}</ul>
        ) : (
          <p className="mt-1 text-sm">The defects found are clear enough to raise in a reply or appeal, with the evidence shown below.</p>
        )}
      </div>

      <Group title="Defects found" items={by('defect')} court={court} />
      <Group title="Contested points" items={by('contested')} court={court} />
      <Group title="Can't tell yet" items={by('cant_tell')} court={court} />
      <Group title="Checked once there is an order" items={later} court={court} collapsed />
      <Group title="No defect" items={by('no_defect')} court={court} collapsed />

      {result.missing_facts_asked.length > 0 && (
        <section className="mt-6 rounded-md border border-rule bg-sheet p-4">
          <div className="label">Facts that would sharpen this report</div>
          <ul className="mt-2 list-disc pl-5 text-sm">{result.missing_facts_asked.map((m, i) => <li key={i}>{String(m)}</li>)}</ul>
        </section>
      )}

      <p className="mt-6 text-xs text-muted">
        Model {result.model} · {result.usage.calls} model calls · {result.usage.tokens_in + result.usage.tokens_out} tokens · {result.usage.seconds}s ·
        Procedure only, not legal advice.
      </p>
    </div>
  )
}
