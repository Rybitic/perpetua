import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// The page may only ever talk to Binance. Enforced by the browser, so not even a bug could send keys elsewhere.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; manifest-src 'self'; img-src 'self' data: blob:; connect-src https://fapi.binance.com https://demo-fapi.binance.com; base-uri 'none'; form-action 'none'";
export default defineConfig({
  base: './',
  plugins: [react(), { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }] }],
  server: { allowedHosts: true }, preview: { allowedHosts: true },
  build: { assetsInlineLimit: 0 },
});
