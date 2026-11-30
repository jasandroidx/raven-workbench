import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// sql.js ships its wasm file; copy it into the build output.
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['sql.js'],
  },
  server: {
    port: 5173,
  },
});
