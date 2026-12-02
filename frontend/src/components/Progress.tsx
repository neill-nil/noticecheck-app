import { useEffect, useRef } from 'react'
import type { Step } from '../api'
import { stepLabel } from '../labels'

const STAGES = [
  ['plan', 'Plan'],
  ['precondition_check', 'Check each step'],
  ['verify', 'Verify evidence'],
  ['handoff', 'Hand-off'],
] as const

/** Live view of the pipeline: the four stages, and every step as the server streams it. */
export default function Progress({ steps, running }: { steps: Step[]; running: boolean }) {
  const end = useRef<HTMLLIElement>(null)
  useEffect(() => end.current?.scrollIntoView({ block: 'nearest' }), [steps.length])
  const current = steps.at(-1)?.stage

  return (
    <div className="rounded-md border border-rule bg-sheet p-4">
      <ol className="flex flex-wrap gap-2 text-xs">
        {STAGES.map(([id, name]) => {
          const seen = steps.some((s) => s.stage === id)
          const active = running && current === id
          return (
            <li key={id} className={`rounded px-2 py-1 ${active ? 'bg-ink text-paper' : seen ? 'bg-ok-soft text-ok' : 'bg-paper text-muted'}`}>
              {name}
            </li>
          )
        })}
      </ol>
      <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto font-mono text-xs">
        {steps.map((s) => (
          <li key={s.step} className="flex gap-2">
            <span className={s.ok === false ? 'text-defect' : 'text-ok'}>{s.ok === false ? '✗' : '✓'}</span>
            <span className="text-ink/80">{stepLabel(s)}</span>
            {s.by === 'rule' && s.output_summary && <span className="text-muted">→ {s.output_summary.replace('_', ' ')}</span>}
          </li>
        ))}
        {running && (
          <li ref={end} className="flex gap-2 text-muted">
            <span className="animate-pulse">●</span> working…
          </li>
        )}
      </ul>
    </div>
  )
}
