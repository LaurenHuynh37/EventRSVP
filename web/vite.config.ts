import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      // Everything under /api goes to the Flask server, so the browser only
      // ever talks to one origin and there's no CORS to configure. Target
      // 127.0.0.1, NOT "localhost": on macOS "localhost" can resolve to the
      // IPv6 address ::1 while Flask listens on IPv4 only, which shows up as
      // a confusing connection-refused error.
      '/api': { target: 'http://127.0.0.1:5002' },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
