import { useTitle } from '../title'
import { Link } from 'react-router-dom'

const STEPS = [
  ['Read', 'A language model reads your documents and fills a form of facts: dates, section, financial years, whether the notice is signed, each step of the proceeding. Every value carries the quote it came from, and quotes not found in your documents are flagged.'],
  ['Confirm', 'You correct the form and answer what no document says, such as how the notice reached you or whether you attended the hearing.'],
  ['Plan', 'The model decides which rules and calculations it needs: the time-limit calculator (with the extension notifications), the statute text, and similar High Court rulings.'],
  ['Check', 'Eight checks are fixed rules written in code (time limits, signature, hearing date, consolidated years…). Five need judgement (was the reply really considered? does the order give reasons?) and go to the model with the statute text.'],
  ['Verify', 'A defect stands only if its quote really appears in your documents. Points courts disagree on are marked contested, with the conflicting rulings attached.'],
  ['Hand off', 'If the reply deadline is within 7 days, recovery has started, the case is out of scope, or too much is unknown, the report says to take it to a professional.'],
]

export default function About() {
  useTitle('How it works')
  return (
    <div className="max-w-3xl">
      <h1 className="font-serif text-3xl font-bold">How it works</h1>
      <ol className="mt-6 space-y-5">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="grid grid-cols-[2.5rem_1fr]">
            <span className="font-serif text-2xl text-muted">{i + 1}</span>
            <div><div className="font-serif text-lg font-semibold">{t}</div><p className="mt-1 text-ink/80">{d}</p></div>
          </li>
        ))}
      </ol>
      <section className="mt-10 rounded-md border border-rule bg-sheet p-5">
        <h2 className="font-serif text-xl font-semibold">How well it works</h2>
        <p className="mt-2 text-ink/80">
          On 125 High Court cases it had never seen, NoticeCheck found the defects the courts found with an F1 score of
          about 0.5, with the right section cited, and it flagged far fewer points nobody argued than a plain model. It
          misses defects when the record does not state the underlying facts, which is common.
          <Link to="/demo" className="ml-1 underline">See it on real cases.</Link>
        </p>
        <p className="mt-3 text-sm text-muted">
          Built from a university research project (LMA Group Project 2026, team Bleed Tokens).
          <a className="ml-1 underline" href="https://github.com/neill-nil/gst-scn-compliance-audit">Research code and report</a>.
        </p>
      </section>
    </div>
  )
}
