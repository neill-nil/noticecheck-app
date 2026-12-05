import { useTitle } from '../title'
import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, type Stats, type Summary } from '../api'
import SignInCard from '../components/SignIn'
import { useAuth } from '../auth'
import { useMe } from '../me'

// Chart colours: the validated categorical slots 1 and 2 (blue, orange) on the white chart surface.
const SERIES_1 = '#257de0'
const SERIES_2 = '#f47230'
const GRID = '#ece8df'
const AXIS = { fontSize: 11, fill: '#6b675f' }

const fmt = {
  int: (n: number) => n.toLocaleString('en-IN'),
  pct: (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`),
  sec: (x: number | null) => (x === null ? '–' : `${x.toFixed(1)}s`),
  usd: (x: number) => `$${x < 1 ? x.toFixed(4) : x.toFixed(2)}`,
  day: (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-md border border-rule bg-sheet p-4">
      <div className="label">{label}</div>
      <div className="mt-1 font-serif text-3xl font-semibold tabular-nums">{value}</div>
      {note && <div className="mt-1 text-xs text-muted">{note}</div>}
    </div>
  )
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-md border border-rule bg-sheet p-4">
      <h2 className="font-serif text-lg font-semibold">{title}</h2>
      <div className="mt-3 h-56">{children}</div>
    </section>
  )
}

/** Tooltip: value first (strong), series name after, keyed with a short line in the series colour. */
function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { name: string; value: number | null; color: string }[]; label?: string; unit: (v: number) => string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded border border-rule bg-sheet px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 text-muted">{label ? fmt.day(label) : ''}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3" style={{ background: p.color }} />
          <b className="tabular-nums">{p.value === null ? '–' : unit(p.value)}</b>
          <span className="text-muted">{p.name}</span>
        </div>
      ))}
    </div>
  )
}

function EndpointRow({ name, s }: { name: string; s: Summary }) {
  return (
    <tr className="border-t border-rule">
      <td className="py-2 pr-3 font-medium">{name}</td>
      <td className="pr-3 tabular-nums">{fmt.int(s.requests)}</td>
      <td className="pr-3 tabular-nums">{fmt.int(s.errors)}</td>
      <td className="pr-3 tabular-nums">{fmt.pct(s.cache_hit_rate)}</td>
      <td className="pr-3 tabular-nums">{fmt.sec(s.p50_seconds)}</td>
      <td className="pr-3 tabular-nums">{fmt.sec(s.p95_seconds)}</td>
      <td className="pr-3 tabular-nums">{fmt.int(s.tokens_in + s.tokens_out)}</td>
      <td className="tabular-nums">{fmt.usd(s.est_cost_usd)}</td>
    </tr>
  )
}

export default function Dashboard() {
  useTitle('Dashboard')
  const { user, ready } = useAuth()
  const { me } = useMe()
  const [days, setDays] = useState(14)
  const [stats, setStats] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    setLoading(true)
    api.stats(days).then((s) => { setStats(s); setError(null) }).catch((e) => setError(e.message)).finally(() => setLoading(false))
  }, [user, days])

  if (ready && !user) return <div className="mx-auto max-w-xl"><SignInCard what="see the dashboard" /></div>
  if (me && !me.is_admin) return <p className="text-muted">The dashboard is for the site's admins.</p>
  if (error && !stats) return <p className="text-defect">{error}</p>
  if (!stats) return <p className="text-muted">Loading…</p>

  const t = stats.totals
  const daily = stats.daily.map((d) => ({ ...d, tokens: d.tokens_in + d.tokens_out }))

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-bold">Usage, latency and cost</h1>
          <p className="mt-1 text-sm text-muted">From the request log: one row per check or document read. No document content is stored.</p>
        </div>
        {/* One filter row above everything it scopes */}
        <div className="flex gap-1 rounded border border-rule bg-sheet p-1 text-sm">
          {[7, 14, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`rounded px-3 py-1 ${d === days ? 'bg-ink text-paper' : 'hover:bg-paper'}`}>{d} days</button>
          ))}
        </div>
      </div>

      <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6 [&>*]:min-w-0">
          <Tile label="Requests" value={fmt.int(t.requests)} note={`${fmt.int(t.errors)} failed · ${fmt.int(t.rate_limited)} rate-limited`} />
          <Tile label="Users" value={fmt.int(t.users)} />
          <Tile label="Cache hit rate" value={fmt.pct(t.cache_hit_rate)} note={`${fmt.int(t.cached_calls)} of ${fmt.int(t.llm_calls + t.cached_calls)} model answers`} />
          <Tile label="Median latency" value={fmt.sec(t.p50_seconds)} note={`p95 ${fmt.sec(t.p95_seconds)}`} />
          <Tile label="Tokens" value={fmt.int(t.tokens_in + t.tokens_out)} note={`${fmt.int(t.tokens_in)} in · ${fmt.int(t.tokens_out)} out`} />
          <Tile label="Est. cost" value={fmt.usd(t.est_cost_usd)} note={`at $${stats.prices.in_per_m}/$${stats.prices.out_per_m} per M tokens; free tier: $0`} />
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <ChartCard title="Requests per day">
            <ResponsiveContainer>
              <BarChart data={daily} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="date" tickFormatter={fmt.day} tick={AXIS} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(28,27,25,0.05)' }} content={<Tip unit={fmt.int} />} />
                <Bar dataKey="requests" name="requests" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Latency per day (successful requests)">
            <ResponsiveContainer>
              <LineChart data={daily} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="date" tickFormatter={fmt.day} tick={AXIS} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} unit="s" />
                <Tooltip cursor={{ stroke: '#6b675f', strokeWidth: 1 }} content={<Tip unit={(v) => fmt.sec(v)} />} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="p95_seconds" name="p95" stroke={SERIES_2} strokeWidth={2} dot={{ r: 6 }} connectNulls />
                <Line dataKey="p50_seconds" name="median (p50)" stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Tokens per day">
            <ResponsiveContainer>
              <BarChart data={daily} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="date" tickFormatter={fmt.day} tick={AXIS} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v))} />
                <Tooltip cursor={{ fill: 'rgba(28,27,25,0.05)' }} content={<Tip unit={fmt.int} />} />
                <Bar dataKey="tokens" name="tokens" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <section className="min-w-0 rounded-md border border-rule bg-sheet p-4">
            <h2 className="font-serif text-lg font-semibold">By request type</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="label"><tr><th className="pb-2 pr-3">Type</th><th className="pr-3">Requests</th><th className="pr-3">Failed</th><th className="pr-3">Cache hits</th><th className="pr-3">p50</th><th className="pr-3">p95</th><th className="pr-3">Tokens</th><th>Est. cost</th></tr></thead>
                <tbody>
                  <EndpointRow name="Checks" s={stats.by_endpoint.check} />
                  <EndpointRow name="Document reads" s={stats.by_endpoint.extract} />
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section className="mt-6 rounded-md border border-rule bg-sheet p-4">
          <h2 className="font-serif text-lg font-semibold">Latest requests</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="label"><tr><th className="pb-2 pr-4">Time</th><th className="pr-4">User</th><th className="pr-4">Type</th><th className="pr-4">Status</th><th className="pr-4">Model calls</th><th className="pr-4">Cached</th><th className="pr-4">Tokens</th><th className="pr-4">Seconds</th><th>Result</th></tr></thead>
              <tbody>
                {stats.recent.map((r, i) => (
                  <tr key={i} className="border-t border-rule">
                    <td className="py-2 pr-4 whitespace-nowrap">{new Date(r.time).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="pr-4 font-mono text-xs">{r.user}</td>
                    <td className="pr-4">{r.endpoint}</td>
                    <td className={`pr-4 ${r.status === 'ok' ? 'text-ok' : r.status === 'error' ? 'text-defect' : 'text-contested'}`}>{r.status.replace('_', ' ')}{r.error ? ` (${r.error})` : ''}</td>
                    <td className="pr-4 tabular-nums">{r.llm_calls}</td>
                    <td className="pr-4 tabular-nums">{r.cached_calls}</td>
                    <td className="pr-4 tabular-nums">{fmt.int(r.tokens)}</td>
                    <td className="pr-4 tabular-nums">{r.seconds.toFixed(1)}</td>
                    <td>{r.defects !== null ? `${r.defects} defect${r.defects === 1 ? '' : 's'}${r.escalate ? ', hand-off' : ''}` : ''}</td>
                  </tr>
                ))}
                {!stats.recent.length && <tr><td colSpan={9} className="py-3 text-muted">No requests yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <details className="mt-6 rounded-md border border-rule bg-sheet p-4">
          <summary className="cursor-pointer label">Daily numbers as a table</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="label"><tr><th className="pb-2 pr-4">Day</th><th className="pr-4">Requests</th><th className="pr-4">Failed</th><th className="pr-4">p50</th><th className="pr-4">p95</th><th className="pr-4">Tokens</th><th>Est. cost</th></tr></thead>
              <tbody>
                {daily.map((d) => (
                  <tr key={d.date} className="border-t border-rule">
                    <td className="py-1.5 pr-4">{fmt.day(d.date)}</td><td className="pr-4 tabular-nums">{d.requests}</td><td className="pr-4 tabular-nums">{d.errors}</td>
                    <td className="pr-4 tabular-nums">{fmt.sec(d.p50_seconds)}</td><td className="pr-4 tabular-nums">{fmt.sec(d.p95_seconds)}</td>
                    <td className="pr-4 tabular-nums">{fmt.int(d.tokens)}</td><td className="tabular-nums">{fmt.usd(d.est_cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  )
}
