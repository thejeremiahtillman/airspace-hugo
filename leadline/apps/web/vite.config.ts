import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the page talks to the agent through this proxy, so both share one origin.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:4177', changeOrigin: false } } },
});
