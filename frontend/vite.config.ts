import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // In development the React dev server forwards /api to FastAPI, so the browser sees one origin
  // (no CORS needed). In production FastAPI serves the built files itself.
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
