import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// sqlite-wasm resolves its own .wasm next to the module; Vite must not pre-bundle it,
// or the asset URL points into node_modules and never reaches the build.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
  server: {
    port: 5173,
    // Published to the tailnet at :8443 by `tailscale serve`; the proxy is pinned
    // to this port and Vite rejects unknown Host headers, so neither may drift.
    strictPort: true,
    host: '127.0.0.1',
    allowedHosts: ['boydscomp.tail20a090.ts.net'],
  },
});
