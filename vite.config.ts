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
    // Dev server only: the published copy is the built app on 4173 (docs/TAILNET.md).
    // Keep the port and host pinned so a dev session cannot drift onto another port.
    strictPort: true,
    host: '127.0.0.1',
    allowedHosts: ['boydscomp.tail20a090.ts.net'],
  },
});
