import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import './index.css'
import About from './pages/About'
import DemoCase from './pages/DemoCase'
import Demos from './pages/Demos'
import Home from './pages/Home'
import NewCheck from './pages/NewCheck'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="check" element={<NewCheck />} />
          <Route path="demo" element={<Demos />} />
          <Route path="demo/:id" element={<DemoCase />} />
          <Route path="about" element={<About />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
