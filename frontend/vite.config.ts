import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'

// The backend reads X-Forwarded-For from private addresses, and this dev
// proxy reaches it through the Docker port mapping, i.e. FROM one. Passing the
// browser's own X-Forwarded-For along (what a proxy does by default) would let
// any client pick the address the backend sees, and with it the rate limits,
// lockouts and organization IP allowlists. So every proxied request, websocket
// upgrades included, carries the address of the socket that actually
// connected, and nothing the client wrote. (backend/internal/middleware/clientip.go)
const pinClientAddress: ProxyOptions['configure'] = (proxy) => {
  const pin = (proxyReq: { setHeader(name: string, value: string): void; removeHeader(name: string): void }, req: { socket?: { remoteAddress?: string } }) => {
    proxyReq.setHeader('X-Forwarded-For', req.socket?.remoteAddress ?? '')
    proxyReq.removeHeader('X-Real-IP')
  }
  proxy.on('proxyReq', pin)
  proxy.on('proxyReqWs', pin)
}

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Strip development logging from production bundles. console.warn/error are
  // kept on purpose — they're the only signal users can screenshot when
  // something breaks in the field.
  esbuild: {
    pure: mode === 'production' ? ['console.log', 'console.debug', 'console.info', 'console.trace'] : [],
  },
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    // Not the original AVIkeep's 5173, and never another free port: passkeys
    // and the settings in .env name this exact address
    // (http://avikeep.localhost:5174).
    port: 5174,
    strictPort: true,
    proxy: {
      // Must come before '/api' — more specific key first. The live-update
      // socket needs ws:true to be upgraded at all, and changeOrigin:false so
      // the browser's real Origin survives the hop: the backend checks it
      // against an allowlist, and rewriting it to the proxy target would fail
      // that check in dev only, which is the most annoying kind of bug.
      '/api/ws': {
        configure: pinClientAddress,
        target: 'ws://localhost:8091',
        ws: true,
        changeOrigin: false,
        secure: false,
      },
      '/api': {
        configure: pinClientAddress,
        target: 'http://localhost:8091',
        changeOrigin: true,
        secure: false,
      },
      // ONLYOFFICE (the opt-in Office mode). Document Server publishes no
      // ports; the nginx container is its only way in, so dev goes through it
      // too. Without this entry Vite answered /onlyoffice/... with index.html,
      // the editor script was HTML, and the Office editor never loaded on
      // :5174. changeOrigin:false keeps "Host: localhost:5174", which nginx
      // forwards so Document Server builds its URLs for this port
      // (nginx.conf, X-Forwarded-Host). ws: co-editing is a websocket.
      '/onlyoffice': {
        configure: pinClientAddress,
        target: 'http://localhost:8090',
        ws: true,
        changeOrigin: false,
        secure: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    // Source maps stay a dev-only tool: production bundles ship without them
    // (no server-side code paths to expose, and smaller deploys).
    sourcemap: mode !== 'production',
    // Disable the module-preload polyfill: it injects a tiny INLINE <script> into
    // index.html, which would be blocked by our strict `script-src 'self'` CSP
    // (no 'unsafe-inline'). Our browser targets support modulepreload natively,
    // so the polyfill is unnecessary — and dropping it keeps the bundle
    // inline-script-free, which is what makes the strict CSP enforceable.
    modulePreload: { polyfill: false },
  },
}))
