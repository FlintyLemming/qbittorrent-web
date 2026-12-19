// Zips dist/ as qbittorrent-web-<version>.zip with the layout qBittorrent's "alternative WebUI" wants:
// qbittorrent-web/public/index.html …  (point the option at the extracted qbittorrent-web folder).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, cpSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const { version } = JSON.parse(readFileSync(root + 'package.json', 'utf8'))
if (!existsSync(root + 'dist/public/index.html')) throw new Error('dist/public/index.html missing: run vite build first')
const stage = root + 'dist/.pkg'
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage + '/qbittorrent-web', { recursive: true })
cpSync(root + 'dist/public', stage + '/qbittorrent-web/public', { recursive: true })
const out = `qbittorrent-web-${version}.zip`
rmSync(root + out, { force: true })
execFileSync('zip', ['-qr', root + out, 'qbittorrent-web'], { cwd: stage, stdio: 'inherit' })
rmSync(stage, { recursive: true, force: true })
console.log(`wrote ${out}`)
