import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

// Vite copies public/ verbatim. Reject accidental private files before upload,
// even when they are untracked or ignored by Git.
const demos = new Map([
  ['demo/midnight-circuit.mp3', '25ace68561b628dd352597232934ee57feec8d2ef4e407a5e6cf90a79a41b82a'],
  ['demo/neon-pulse.mp3', 'da8cc8f78850c22dbb58e60533d5f94f3cd198e3bdacfdbd9615bfd10c463c62'],
])
const vendor = 'vendor/mediapipe/'
const manifest = JSON.parse(await readFile('public/' + vendor + 'manifest.json', 'utf8'))
const pinned = new Map(manifest.assets.map(asset => [vendor + asset.path, asset.sha256]))
const allowed = /^(?:index\.html|robots\.txt|sitemap\.xml|assets\/[\w.-]+\.(?:css|js|webp|jpg|png)|casa\/(?:(?:hero|terrace|hands|record)\.webp|cover\.png|sun\.svg)|images\/gesture-hand\.png|ultra-vision-(?:icon|social)\.png|demo\/README\.md|vendor\/mediapipe\/(?:LICENSE-APACHE-2\.0\.txt|THIRD_PARTY_NOTICES\.md|manifest\.json|tasks-vision\/[\d.]+\/wasm\/vision_wasm_(?:module_|nosimd_)?internal\.(?:js|wasm)))$/
async function check(root, dir = '') {
  for (const entry of await readdir(resolve(root, dir), { withFileTypes: true })) {
    const path = dir + entry.name
    if (entry.isDirectory()) {
      await check(root, path + '/')
      continue
    }
    if (!entry.isFile() || !(allowed.test(path) || demos.has(path) || path === '.vite/manifest.json')) {
      throw new Error('Unexpected file in public build. Review the contents of dist before deployment.')
    }
    const data = await readFile(resolve(root, path))
    // The upstream WASM contains compiler paths. Accept only exact pinned bytes.
    if (path.startsWith(vendor + 'tasks-vision/')) {
      if (createHash('sha256').update(data).digest('hex') !== pinned.get(path)) {
        throw new Error('Unexpected MediaPipe file.')
      }
      pinned.delete(path)
      continue
    }
    if (demos.has(path)) {
      if (createHash('sha256').update(data).digest('hex') !== demos.get(path)) {
        throw new Error('Unexpected audio in the demo set.')
      }
      demos.delete(path)
    }
    if (/(?:\/(?:Users|home)\/[^/ ]+\/|\/var\/folders\/|[a-z]:\\Users\\|__casa_local|CASA_LOCAL_|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(data.toString('latin1'))) {
      throw new Error('Possible private data in production output. Review dist locally.')
    }
  }
}
await check(resolve('dist'))
if (pinned.size) throw new Error('Missing pinned runtime asset.')
if (demos.size) throw new Error('Missing original demo audio.')
console.log('Public asset list and demo audio checks passed.')
