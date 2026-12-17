import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

/** Keep the policy on static hosts, including the generated SPA fallback.
 * Only Vite's development server needs its inline React refresh preamble. */
function browserSecurityPolicy(): Plugin {
  return {
    name: 'nebulosa-browser-security-policy',
    transformIndexHtml: {
      order: 'pre',
      handler(_html, { server }) {
        const directives = [
          "base-uri 'none'",
          "object-src 'none'",
          "img-src 'self' data: blob: https://wsrv.nl",
          "worker-src 'self'",
          'frame-src https://www.youtube-nocookie.com https://www.bitchute.com',
          ...(!server ? ["script-src 'self'", "script-src-attr 'none'"] : []),
        ];
        return [{
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: directives.join('; ') },
          injectTo: 'head-prepend',
        }];
      },
    },
  };
}

/**
 * Copies dist/index.html to dist/404.html after build.
 * Enables static hosts like Render and GitHub Pages that fallback to 404.html
 * to automatically boot the full SPA on sub-routes.
 */
function spaFallbackPlugin(): Plugin {
  return {
    name: 'spa-fallback-plugin',
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist');
      const indexPath = path.join(distDir, 'index.html');
      const fallback404 = path.join(distDir, '404.html');
      if (fs.existsSync(indexPath)) {
        fs.copyFileSync(indexPath, fallback404);
      }
    }
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    browserSecurityPolicy(),
    react(),
    tailwindcss(),
    spaFallbackPlugin()
  ],
  appType: 'spa',
  worker: { format: 'es' },
  server: {
    port: 3000,
    host: '0.0.0.0'
  },
  preview: {
    port: 3000,
    host: '0.0.0.0'
  }
});
