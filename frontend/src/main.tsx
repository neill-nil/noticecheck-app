import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth'
import Layout from './components/Layout'
import { MeProvider } from './me'
import './index.css'
import About from './pages/About'
import DemoCase from './pages/DemoCase'
import Demos from './pages/Demos'
import Home from './pages/Home'
import NewCheck from './pages/NewCheck'
import NotFound from './pages/NotFound'

// The dashboard pulls in the chart library; load it only when an admin opens the page (code splitting).
const Dashboard = lazy(() => import('./pages/Dashboard'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider><MeProvider><BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="check" element={<NewCheck />} />
          <Route path="demo" element={<Demos />} />
          <Route path="demo/:id" element={<DemoCase />} />
          <Route path="about" element={<About />} />
          <Route path="dashboard" element={<Suspense fallback={<p className="text-muted">Loading…</p>}><Dashboard /></Suspense>} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter></MeProvider></AuthProvider>
  </StrictMode>,
)
