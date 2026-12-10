import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Forward /api calls to the backend, so the browser sees ONE origin (no CORS setup needed)
    // and the httpOnly session cookie is sent automatically.
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
})
