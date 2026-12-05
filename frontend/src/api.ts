// Typed client for the FastAPI backend. Types mirror backend/app/schemas.py.
import { idToken } from './auth'
import type { Verdict } from './labels'

export type Fact<T> = { value: T | null; quote: string | null; para: number | null }
export type Notice = {
  date: Fact<string>; reply_due: Fact<string>; hearing_date_given: Fact<boolean>; hearing_date: Fact<string>
  service_mode: Fact<string>; signed: Fact<boolean>; summary_only: Fact<boolean>
}
export type Event = { date: string | null; type: string; quote: string; para: number | null }
export type Content = { type: string; quote: string; para: number | null }
export type CaseRecord = {
  schema_version?: string
  provision: Fact<string>; financial_years: Fact<string[]>; notices: Notice[]
  order: { date: Fact<string>; signed: Fact<boolean>; service_mode: Fact<string> }
  events: Event[]; document_contents: Content[]
  [key: string]: unknown
}
export type View = 'full_record' | 'notice_only'

export type Evidence = { source: 'record' | 'statute' | 'caselaw'; ref: string | null; quote: string }
export type Finding = {
  type: string; verdict: Verdict; provision: string | null; evidence: Evidence[]
  missing_facts: string[]; confidence: number | null; note?: string | null
}
export type CheckResult = {
  id: string; view: View | null; findings: Finding[]; handoff: { escalate: boolean; reasons: string[] }
  missing_facts_asked: string[]; usage: { calls: number; tokens_in: number; tokens_out: number; seconds: number }
  model: string
}
export type Step = {
  step: number; stage: string; tool?: string | null; defect?: string; by?: string; ok?: boolean
  args?: Record<string, unknown>; output_summary?: string; seconds?: number
}
export type Paragraph = { n: number; doc: string; text: string }
export type Extraction = { record: CaseRecord; paragraphs: Paragraph[]; unverified: string[]; view: View; model: string }
export type Sample = { id: string; title: string; stage: View; text: string }
export type Limits = Record<'check' | 'extract', { limit: number; left: number }>
export type Me = { uid: string; email: string | null; name: string | null; is_admin: boolean; limits: Limits }
export type Summary = {
  requests: number; ok: number; errors: number; rate_limited: number; users: number; llm_calls: number
  cached_calls: number; cache_hit_rate: number | null; tokens_in: number; tokens_out: number
  est_cost_usd: number; p50_seconds: number | null; p95_seconds: number | null
}
export type Stats = {
  days: number; prices: { in_per_m: number; out_per_m: number }; totals: Summary
  by_endpoint: Record<'check' | 'extract', Summary>; daily: (Summary & { date: string })[]
  recent: { time: string; user: string; endpoint: string; status: string; model: string | null; llm_calls: number
    cached_calls: number; tokens: number; seconds: number; defects: number | null; escalate: boolean | null; error: string | null }[]
}
export type DemoSummary = { id: string; court: string; case_no: string; decision_date: string; court_found: string[]; disposition: string }
export type DemoCase = {
  id: string; court: string; case_no: string; decision_date: string
  inputs: { full_record: { record: CaseRecord; as_of_date: string }; notice_only: { record: CaseRecord; as_of_date: string } | null }
  court_findings: { type: string; finding: string; quote: string; para: number | null }[]
  outcome: { disposition: string; remanded: boolean; quote: string }
  recorded_run: { system: string; output: CheckResult & { cnr: string }; trace: Step[] }
}

async function authHeaders(): Promise<Record<string, string>> {
  const t = await idToken()
  return t ? { Authorization: `Bearer ${t}` } : {}
}

/** fetch, with a plain message when the server cannot be reached at all (offline, DNS, server down). */
async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error("Can't reach NoticeCheck right now. Check your internet connection and try again.")
  }
}

/** A readable message for a failed response: the API's own message when it sent one, else a plain one by status. */
async function failure(res: Response): Promise<Error> {
  const body = await res.json().catch(() => null)
  const d = body?.detail
  if (typeof d === 'string') return new Error(d)
  if (Array.isArray(d)) {
    return new Error('Some details are not in the expected form: ' +
      d.map((x: { loc?: string[]; msg: string }) => `${x.loc?.slice(-2).join('.') ?? ''}: ${x.msg}`).join('; '))
  }
  if (res.status === 429) return new Error('The site is busy right now. Please try again in a minute.')
  if (res.status >= 500) return new Error(`Something went wrong on our side (error ${res.status}). Please try again in a minute.`)
  return new Error(`The request failed (error ${res.status}).`)
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, { ...init, headers: { ...(init.headers ?? {}), ...(await authHeaders()) } })
  if (!res.ok) throw await failure(res)
  return res.json()
}

export const api = {
  meta: () => call<{ backend: string; model: string }>('/api/meta'),
  me: () => call<Me>('/api/me'),
  stats: (days: number) => call<Stats>(`/api/admin/stats?days=${days}`),
  demos: () => call<DemoSummary[]>('/api/demo'),
  demo: (id: string) => call<DemoCase>(`/api/demo/${id}`),
  samples: () => call<Sample[]>('/api/samples'),
  extract: (files: File[], text: string) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    form.append('text', text)
    return call<Extraction>('/api/extract', { method: 'POST', body: form })
  },
}

/** Runs a check and reports each pipeline step as it streams in (Server-Sent Events over a POST).
 *  The browser's EventSource only does GET, so the stream is read by hand from fetch's body. */
export async function streamCheck(
  body: { record: CaseRecord; view: View; as_of_date?: string },
  onStep: (s: Step) => void,
  signal?: AbortSignal,
): Promise<CheckResult> {
  const res = await send('/api/check/stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) }, body: JSON.stringify(body), signal,
  })
  if (!res.ok || !res.body) throw await failure(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    let chunk: ReadableStreamReadResult<string>
    try {
      chunk = await reader.read()
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new Error('The connection dropped before the check finished. Please try again.')
    }
    const { value, done } = chunk
    if (done) break
    buffer += value
    let cut
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      const kind = block.match(/^event: (.*)$/m)?.[1]
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null')
      if (kind === 'step') onStep(data)
      else if (kind === 'result') return data
      else if (kind === 'error') throw new Error(data.message)
    }
  }
  throw new Error('The connection closed before the check finished.')
}
