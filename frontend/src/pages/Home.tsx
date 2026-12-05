import { useTitle } from '../title'
import { Link } from 'react-router-dom'
import { DEFECTS } from '../labels'

export default function Home() {
  useTitle()
  return (
    <div>
      <section className="max-w-3xl py-6">
        <div className="label">GST show cause notices · sections 73 and 74</div>
        <h1 className="mt-2 font-serif text-4xl font-bold leading-tight sm:text-5xl">
          Was your GST notice issued the way the law requires?
        </h1>
        <p className="mt-4 text-lg text-ink/80">
          High Courts set aside demand orders every week for procedural lapses: no hearing, an ignored reply, an unsigned
          notice, a deadline missed. NoticeCheck reads your notice and order and checks each step, citing the section and
          quoting your documents.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/check" className="btn">Check my notice</Link>
          <Link to="/demo" className="btn-quiet">See it on real court cases</Link>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="font-serif text-2xl font-semibold">The 13 checks</h2>
        <p className="mt-1 text-sm text-muted">Each one comes back as defect, no defect, contested (courts disagree) or can't tell (a fact is missing).</p>
        <div className="mt-4 grid gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(DEFECTS).map(([k, d]) => (
            <div key={k} className="bg-sheet p-4">
              <div className="font-serif font-semibold">{d.title}</div>
              <div className="mt-1 text-sm text-muted">{d.plain}</div>
            </div>
          ))}
          <div className="hidden bg-sheet sm:block lg:col-span-2" />
        </div>
      </section>

      <section className="mt-10 grid gap-6 sm:grid-cols-3">
        {[
          ['Procedure, not tax', 'It never says whether the tax is owed, only whether the department followed the steps the law sets.'],
          ['Every finding has evidence', 'A defect needs a quote from your own documents; otherwise the answer is "can\'t tell".'],
          ['Knows when to stop', 'Close deadlines, recovery action, or an unclear record are handed to a professional.'],
        ].map(([t, d]) => (
          <div key={t} className="border-t-2 border-ink pt-3">
            <div className="font-serif text-lg font-semibold">{t}</div>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </div>
        ))}
      </section>
    </div>
  )
}
