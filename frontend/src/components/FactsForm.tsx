import type { ReactNode } from 'react'
import type { CaseRecord, Content, Event, Fact, View } from '../api'
import { CONTENT_TYPES, EVENT_TYPES, SERVICE_MODES } from '../labels'

const USER = 'Stated by the user.'

/** A fact the user typed or changed keeps no document quote: it is marked as the user's statement. */
function userFact<T>(value: T | null): Fact<T> {
  return { value, quote: value === null ? null : USER, para: null }
}

function emptyFact<T>(): Fact<T> {
  return { value: null, quote: null, para: null }
}

export function emptyRecord(): CaseRecord {
  return {
    schema_version: '0.1',
    provision: emptyFact(), financial_years: emptyFact(),
    notices: [{ date: emptyFact(), reply_due: emptyFact(), hearing_date_given: emptyFact(), hearing_date: emptyFact(),
      service_mode: emptyFact(), signed: emptyFact(), summary_only: emptyFact() }],
    order: { date: emptyFact(), signed: emptyFact(), service_mode: emptyFact() },
    events: [], document_contents: [],
  }
}

function Source({ fact, flagged }: { fact: Fact<unknown>; flagged: boolean }) {
  if (fact.value === null) return <p className="mt-1 text-xs text-contested">Not in your documents. Please answer if you know.</p>
  if (!fact.quote || fact.quote === USER) return <p className="mt-1 text-xs text-muted">Your answer.</p>
  return (
    <p className={`mt-1 text-xs ${flagged ? 'text-defect' : 'text-muted'}`}>
      {flagged ? 'Check this, the quote was not found in your documents: ' : 'From your documents: '}
      <span className="font-serif italic">“{fact.quote}”</span>
    </p>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[14rem_1fr] sm:gap-4">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <div>{children}</div>
    </div>
  )
}

function YesNo({ value, onChange, yes = 'Yes', no = 'No' }: { value: boolean | null; onChange: (v: boolean | null) => void; yes?: string; no?: string }) {
  const opt = (v: boolean | null, text: string) => (
    <button type="button" onClick={() => onChange(v)}
      className={`rounded border px-3 py-1 text-sm ${value === v ? 'border-ink bg-ink text-paper' : 'border-rule bg-sheet hover:border-ink'}`}>
      {text}
    </button>
  )
  return <div className="flex flex-wrap gap-2">{opt(true, yes)}{opt(false, no)}{opt(null, "Don't know")}</div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 rounded-md border border-rule bg-sheet px-4 py-2">
      <h2 className="border-b border-rule py-2 font-serif text-lg font-semibold">{title}</h2>
      <div className="divide-y divide-rule">{children}</div>
    </section>
  )
}

type Answer = 'yes' | 'no' | 'unknown'

/** Questions no document answers. Each answer adds or removes one kind of step in the proceeding. */
const QUESTIONS: { q: string; yes: string; no?: string; dated?: boolean }[] = [
  { q: 'Did you file a reply to the notice?', yes: 'reply_filed', no: 'reply_not_filed', dated: true },
  { q: 'Did you attend a personal hearing?', yes: 'hearing_attended', no: 'hearing_missed', dated: true },
  { q: 'Did you ask for the hearing to be adjourned?', yes: 'adjournment_requested', dated: true },
  { q: 'Has the department started recovery (for example a bank attachment)?', yes: 'recovery_or_attachment' },
]

export default function FactsForm({ record, setRecord, view, setView, unverified }: {
  record: CaseRecord; setRecord: (r: CaseRecord) => void; view: View; setView: (v: View) => void; unverified: string[]
}) {
  const notice = record.notices[0] ?? emptyRecord().notices[0]
  const flagged = (path: string) => unverified.some((u) => u === path || u.startsWith(path + '.'))
  const setNotice = (key: keyof typeof notice, value: unknown) =>
    setRecord({ ...record, notices: [{ ...notice, [key]: userFact(value) }, ...record.notices.slice(1)] })
  const setOrder = (key: keyof CaseRecord['order'], value: unknown) =>
    setRecord({ ...record, order: { ...record.order, [key]: userFact(value) } })
  const setEvents = (events: Event[]) =>
    setRecord({ ...record, events: [...events].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999')) })
  const setContents = (document_contents: Content[]) => setRecord({ ...record, document_contents })

  const answer = (yes: string, no?: string): Answer =>
    record.events.some((e) => e.type === yes) ? 'yes' : no && record.events.some((e) => e.type === no) ? 'no' : 'unknown'
  const dateOf = (type: string) => record.events.find((e) => e.type === type)?.date ?? ''
  const setAnswer = (yes: string, no: string | undefined, a: Answer, date?: string) => {
    const others = record.events.filter((e) => e.type !== yes && e.type !== no)
    const kept = record.events.filter((e) => e.type === (a === 'yes' ? yes : no))
    const add = (type: string): Event[] => kept.length ? kept : [{ date: date || null, type, quote: `${USER} ${EVENT_TYPES[type]}.`, para: null }]
    setEvents(a === 'yes' ? [...others, ...add(yes)] : a === 'no' && no ? [...others, ...add(no)] : others)
  }
  const setAnswerDate = (type: string, date: string) =>
    setEvents(record.events.map((e) => (e.type === type ? { ...e, date: date || null } : e)))

  return (
    <div>
      <Section title="What you have">
        <Row label="Stage" hint="Order-stage checks need the order.">
          <div className="flex flex-wrap gap-2">
            {(['notice_only', 'full_record'] as View[]).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={`rounded border px-3 py-1 text-sm ${view === v ? 'border-ink bg-ink text-paper' : 'border-rule bg-sheet hover:border-ink'}`}>
                {v === 'notice_only' ? 'Only the notice so far' : 'The order has been passed'}
              </button>
            ))}
          </div>
        </Row>
      </Section>

      <Section title="The show cause notice">
        <Row label="Section" hint="73: no fraud alleged. 74: fraud or suppression alleged.">
          <select className="field max-w-xs" value={record.provision.value ?? ''}
            onChange={(e) => setRecord({ ...record, provision: userFact(e.target.value || null) })}>
            <option value="">Don't know</option><option value="73">Section 73</option><option value="74">Section 74</option>
          </select>
          <Source fact={record.provision} flagged={flagged('provision')} />
        </Row>
        <Row label="Financial years" hint="Comma separated, e.g. 2018-19, 2019-20">
          <input className="field max-w-xs" value={(record.financial_years.value ?? []).join(', ')}
            onChange={(e) => {
              const years = e.target.value.split(/[,\s]+/).filter(Boolean)
              setRecord({ ...record, financial_years: userFact(years.length ? years : null) })
            }} />
          <Source fact={record.financial_years} flagged={flagged('financial_years')} />
        </Row>
        <Row label="Date of the notice">
          <input type="date" className="field max-w-xs" value={notice.date.value ?? ''} onChange={(e) => setNotice('date', e.target.value || null)} />
          <Source fact={notice.date} flagged={flagged('notices.0.date')} />
        </Row>
        <Row label="Reply due by">
          <input type="date" className="field max-w-xs" value={notice.reply_due.value ?? ''} onChange={(e) => setNotice('reply_due', e.target.value || null)} />
          <Source fact={notice.reply_due} flagged={flagged('notices.0.reply_due')} />
        </Row>
        <Row label="Hearing date in the notice" hint="DRC-01 often says NA.">
          <YesNo value={notice.hearing_date_given.value} onChange={(v) => setNotice('hearing_date_given', v)} yes="A date was given" no="No date (NA)" />
          {notice.hearing_date_given.value && (
            <input type="date" className="field mt-2 max-w-xs" value={notice.hearing_date.value ?? ''} onChange={(e) => setNotice('hearing_date', e.target.value || null)} />
          )}
          <Source fact={notice.hearing_date_given} flagged={flagged('notices.0.hearing_date_given')} />
        </Row>
        <Row label="Signed?" hint="A signature or 'digitally signed by'.">
          <YesNo value={notice.signed.value} onChange={(v) => setNotice('signed', v)} />
          <Source fact={notice.signed} flagged={flagged('notices.0.signed')} />
        </Row>
        <Row label="Detailed notice attached?" hint="Or only the one-page DRC-01 summary?">
          <YesNo value={notice.summary_only.value === null ? null : !notice.summary_only.value}
            onChange={(v) => setNotice('summary_only', v === null ? null : !v)} yes="Yes, a detailed notice" no="Only the summary" />
          <Source fact={notice.summary_only} flagged={flagged('notices.0.summary_only')} />
        </Row>
        <Row label="How did it reach you?">
          <select className="field max-w-sm" value={notice.service_mode.value ?? ''} onChange={(e) => setNotice('service_mode', e.target.value || null)}>
            <option value="">Don't know</option>
            {Object.entries(SERVICE_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <Source fact={notice.service_mode} flagged={flagged('notices.0.service_mode')} />
        </Row>
      </Section>

      {view === 'full_record' && (
        <Section title="The demand order">
          <Row label="Date of the order">
            <input type="date" className="field max-w-xs" value={record.order.date.value ?? ''} onChange={(e) => setOrder('date', e.target.value || null)} />
            <Source fact={record.order.date} flagged={flagged('order.date')} />
          </Row>
          <Row label="Signed?">
            <YesNo value={record.order.signed.value} onChange={(v) => setOrder('signed', v)} />
            <Source fact={record.order.signed} flagged={flagged('order.signed')} />
          </Row>
          <Row label="How did it reach you?">
            <select className="field max-w-sm" value={record.order.service_mode.value ?? ''} onChange={(e) => setOrder('service_mode', e.target.value || null)}>
              <option value="">Don't know</option>
              {Object.entries(SERVICE_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <Source fact={record.order.service_mode} flagged={flagged('order.service_mode')} />
          </Row>
        </Section>
      )}

      <Section title="Questions your documents can't answer">
        {QUESTIONS.map(({ q, yes, no, dated }) => {
          const a = answer(yes, no)
          return (
            <Row key={yes} label={q}>
              <div className="flex flex-wrap items-center gap-2">
                {(['yes', 'no', 'unknown'] as Answer[]).map((opt) => (
                  <button key={opt} type="button" onClick={() => setAnswer(yes, no, opt)}
                    className={`rounded border px-3 py-1 text-sm ${a === opt ? 'border-ink bg-ink text-paper' : 'border-rule bg-sheet hover:border-ink'}`}>
                    {opt === 'yes' ? 'Yes' : opt === 'no' ? 'No' : "Don't know"}
                  </button>
                ))}
                {dated && a === 'yes' && (
                  <input type="date" className="field max-w-[11rem]" value={dateOf(yes)} onChange={(e) => setAnswerDate(yes, e.target.value)} />
                )}
              </div>
            </Row>
          )
        })}
      </Section>

      <Section title="Steps in the proceeding">
        <div className="space-y-2 py-3">
          {record.events.length === 0 && <p className="text-sm text-muted">No steps yet.</p>}
          {record.events.map((ev, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[10rem_14rem_1fr_auto]">
              <input type="date" className="field" value={ev.date ?? ''}
                onChange={(e) => setEvents(record.events.map((x, j) => (j === i ? { ...x, date: e.target.value || null } : x)))} />
              <select className="field" value={ev.type}
                onChange={(e) => setEvents(record.events.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>
                {Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input className="field" value={ev.quote} placeholder="What happened"
                onChange={(e) => setEvents(record.events.map((x, j) => (j === i ? { ...x, quote: e.target.value, para: null } : x)))} />
              <button type="button" className="text-sm text-muted hover:text-defect" onClick={() => setEvents(record.events.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn-quiet mt-1"
            onClick={() => setRecord({ ...record, events: [...record.events, { date: null, type: 'other', quote: USER, para: null }] })}>
            Add a step
          </button>
        </div>
      </Section>

      <Section title="What the documents say">
        <div className="space-y-2 py-3">
          <p className="text-xs text-muted">The notice's grounds, any fraud allegation, the reply's arguments and the order's reasoning, in the documents' own words.</p>
          {record.document_contents.map((c, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[14rem_1fr_auto]">
              <select className="field" value={c.type}
                onChange={(e) => setContents(record.document_contents.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>
                {Object.entries(CONTENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <textarea className="field min-h-[2.5rem]" rows={2} value={c.quote}
                onChange={(e) => setContents(record.document_contents.map((x, j) => (j === i ? { ...x, quote: e.target.value, para: null } : x)))} />
              <button type="button" className="text-sm text-muted hover:text-defect" onClick={() => setContents(record.document_contents.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn-quiet mt-1"
            onClick={() => setContents([...record.document_contents, { type: 'scn_ground', quote: '', para: null }])}>
            Add a passage
          </button>
        </div>
      </Section>
    </div>
  )
}
