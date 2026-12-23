import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Same address in development and behind the local evidence server.
const cleanDashboardUrl: Plugin = {
  name: 'clean-dashboard-url',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/dashboard') req.url = '/dashboard.html';
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), cleanDashboardUrl],
  resolve: { alias: { '@': at('./src/vendor/bklit') } },
  build: {
    outDir: at('../dashboard/app'),
    emptyOutDir: true,
    // The evidence server sends a strict CSP, so nothing may be inlined as a data: URL.
    assetsInlineLimit: 0,
    rolldownOptions: { input: { index: at('./index.html'), dashboard: at('./dashboard.html') } },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [at('..')] },
    proxy: Object.fromEntries(['/api', '/export'].map(path => [path, {
      target: `http://127.0.0.1:${process.env.DAYBREAK_PORT ?? 4173}`, changeOrigin: true,
    }])),
  },
});
