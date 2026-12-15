import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'
import { readFile } from 'node:fs/promises'

// The local studio may opt into exactly two private audio files. No paths or
// media enter public/, the Vite client environment or the production bundle.
function localStudioSet(): Plugin {
  return {
    name: 'local-studio-set',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir, 'CASA_LOCAL_')
      server.middlewares.use(async (req, res, next) => {
        const deck = req.url?.match(/^\/__casa_local\/([ab])$/)?.[1]
        if (!deck) return next()
        const host = req.headers.host ?? ''
        const ip = req.socket.remoteAddress
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        if (req.method !== 'GET' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip ?? '') ||
            !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) ||
            req.headers['sec-fetch-site'] !== 'same-origin' || req.headers['x-casa-set'] !== '1') {
          res.writeHead(403).end()
          return
        }
        if (!env.CASA_LOCAL_A && !env.CASA_LOCAL_B) {
          res.writeHead(204).end()
          return
        }
        try {
          const { path, title, bpm, offset } = JSON.parse(env['CASA_LOCAL_' + deck.toUpperCase()])
          if (!path.toLowerCase().endsWith('.mp3') || !title || !(bpm > 0) || !(offset >= 0)) throw Error()
          const audio = await readFile(path)
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg', 'Content-Length': audio.length,
            'X-Casa-Title': encodeURIComponent(title), 'X-Casa-BPM': String(bpm), 'X-Casa-Offset': String(offset),
          }).end(audio)
        } catch {
          res.writeHead(404).end()
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localStudioSet()],
  build: {
    manifest: true,
  },
  test: {
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // Audio generation and model fixtures are CPU/memory-heavy. Run them in one
    // worker so they do not starve interaction tests on contributor laptops.
    maxWorkers: 1,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        // Ignore Finder-style local duplicate files without touching them.
        'src/**/* 2.{ts,tsx}',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        // Keep the safety net close to the current suite while leaving a small
        // amount of headroom for honest refactors. Lowering these values should
        // require an explicit review rather than silently eroding coverage.
        statements: 80,
        branches: 72,
        functions: 76,
        lines: 82,
      },
    },
  },
})
