import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The dev proxy keeps the API same-origin, so the httpOnly refresh cookie
// (SameSite=Strict, path /api/v1/auth) works without extra CORS setup.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
