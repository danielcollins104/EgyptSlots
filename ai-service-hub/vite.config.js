import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

function subdomainRewritePlugin() {
  return {
    name: 'subdomain-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const host = (req.headers.host || '').split(':')[0].toLowerCase();
        const url = req.url || '/';

        // Skip Vite internals, assets, and source modules
        if (
          url.startsWith('/@') ||
          url.startsWith('/src/') ||
          url.startsWith('/node_modules/') ||
          url.startsWith('/images/') ||
          url.includes('.')
        ) {
          return next();
        }

        if (host.startsWith('fonebotz.') || host.startsWith('daniel.')) {
          if (!url.startsWith('/fonebotz')) {
            req.url = '/fonebotz/index.html';
          }
        } else if (host.startsWith('legacy.')) {
          if (!url.startsWith('/legacy')) {
            req.url = '/legacy/index.html';
          }
        } else if (url === '/fonebotz' || url === '/fonebotz/' || url.startsWith('/fonebotz?')) {
          req.url = '/fonebotz/index.html';
        } else if (url === '/legacy' || url === '/legacy/' || url.startsWith('/legacy?')) {
          req.url = '/legacy/index.html';
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), subdomainRewritePlugin()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        fonebotz: resolve(__dirname, 'fonebotz/index.html'),
        legacy: resolve(__dirname, 'legacy/index.html'),
      },
    },
  },
  server: {
    port: 5175,
    strictPort: false,
  },
});
