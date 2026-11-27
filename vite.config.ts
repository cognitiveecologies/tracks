import 'dotenv/config';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite gets PORT, Express gets API_PORT. Deliberately different vars: the two
// colliding is a maddening failure mode to debug.
const API_PORT = Number(process.env.API_PORT ?? 6478);

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT ?? 6473),
    proxy: { '/api': `http://localhost:${API_PORT}` },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
