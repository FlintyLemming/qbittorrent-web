import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'
import { fileURLToPath } from 'node:url'
import pkg from './package.json' with { type: 'json' }

// The qBittorrent WebUI to proxy /api to in `pnpm dev`; `pnpm dev:mock` serves a simulated one instead (mock/).
const backend = process.env.QBT_BACKEND ?? 'http://localhost:8080'
const useMock = process.env.QBT_MOCK === '1'

/** In-process mock of the qBittorrent Web API v2 (mock/server.ts), mounted on the dev server under /api/v2. */
function mockApi(): Plugin {
  return {
    name: 'qbw-mock-api',
    apply: 'serve',
    async configureServer(server) {
      const { createMockHandler } = await server.ssrLoadModule('/mock/server.ts')
      server.middlewares.use(createMockHandler())
    },
  }
}

export default defineConfig({
  // Relative asset URLs: qBittorrent serves an alternative WebUI from its root, and a reverse proxy may mount it lower.
  base: './',
  plugins: [solid(), ...(useMock ? [mockApi()] : [])],
  // qBittorrent's "alternative WebUI" folder holds public/ (served to everyone) and private/ (after login, falling back
  // to public/): the whole app lives in public/ and signs in by itself.
  build: { target: 'es2022', outDir: 'dist/public', emptyOutDir: true, modulePreload: { polyfill: false } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: { '~': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    proxy: useMock
      ? undefined
      : {
          '/api': {
            target: backend,
            changeOrigin: true,
            secure: false,
            configure(proxy) {
              // qBittorrent's CSRF protection compares Origin and Referer with its own host: present them as its own.
              const origin = new URL(backend).origin
              proxy.on('proxyReq', (req) => {
                if (req.getHeader('origin')) req.setHeader('origin', origin)
                if (req.getHeader('referer')) req.setHeader('referer', origin + '/')
              })
            },
          },
        },
  },
  // testTimeout stays well above asyncUtilTimeout (tests/setup.ts) so a failing wait reports its own message and DOM.
  test: { environment: 'jsdom', env: { TZ: 'UTC' }, setupFiles: ['./tests/setup.ts'], testTimeout: 15_000 },
})
