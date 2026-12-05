import { Link } from 'react-router-dom'
import { useTitle } from '../title'

export default function NotFound() {
  useTitle('Page not found')
  return (
    <div className="max-w-xl py-10">
      <div className="label">404</div>
      <h1 className="mt-2 font-serif text-3xl font-bold">There is no page here</h1>
      <p className="mt-3 text-muted">The link may be mistyped, or the page may have moved.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/" className="btn">Go to the home page</Link>
        <Link to="/demo" className="btn-quiet">See the court cases</Link>
      </div>
    </div>
  )
}
