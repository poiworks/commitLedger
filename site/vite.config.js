// vite.config.js – build settings for the commitLedger site.
//
// The site is static: `npm run build` writes plain files to dist/ that any
// static host (GitHub Pages) can serve. There is no backend.
//
// Privacy: in the production build a Content-Security-Policy is added to
// index.html that only lets the page talk to its own origin (connect-src
// 'self', for the demo record). Dropped files are read in memory and can't be
// sent anywhere else, even by a bug or a compromised dependency.
//
// Hosting: GitHub Pages at https://commitledger.dev (.github/workflows/site.yml).
// base './' keeps every path relative, so the same build also works under
// poiworks.github.io/commitLedger/ or opened from a local folder.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // ECharts sets inline styles on its SVG
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",               // only the page's own files (the demo record)
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Adds the CSP <meta> tag to index.html, in production builds only (the dev server needs websockets). */
const cspPlugin = {
  name: 'commit-ledger-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
};

export default defineConfig({
  base: './',            // relative paths: works on GitHub Pages under /<repo>/ and from a local folder
  plugins: [react(), tailwindcss(), cspPlugin],
  // assetsInlineLimit 0: never turn small files (font subsets) into data: URLs – the CSP only allows our own files.
  build: { sourcemap: false, chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
});
