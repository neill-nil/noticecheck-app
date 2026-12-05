import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read VITE_* settings from the repo-root .env; only variables with that prefix are put in the browser code.
  envDir: '..',
  // In development the React dev server forwards /api to FastAPI, so the browser sees one origin
  // (no CORS needed). In production FastAPI serves the built files itself.
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
