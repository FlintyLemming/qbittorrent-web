// Renders the README screenshots with headless Chrome from a dev server running the mock backend:
//   pnpm dev:mock            (in one terminal)
//   pnpm screenshots [url]   (default http://localhost:5173)
// Writes docs/screenshots/torrents.png (light), torrents-dark.png and mobile-dark.png. Chrome is driven over the
// DevTools protocol with Node's own WebSocket, so nothing needs installing; CHROME overrides the browser's path.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.argv[2] ?? 'http://localhost:5173').replace(/\/+$/, '')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const OUT = fileURLToPath(new URL('../docs/screenshots/', import.meta.url))
// The mock's own account (mock/server.ts): this script only ever signs in to a local mock.
const MOCK_LOGIN = 'username=admin&password=adminadmin'

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error(`${BASE}: only a local mock dev server is supported`)
if (!existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME} (set CHROME)`)

const SHOTS = [
  { file: 'torrents.png', width: 1760, height: 1100, scale: 2, theme: 'light', select: 'enwiki-20241201' },
  { file: 'torrents-dark.png', width: 1760, height: 1100, scale: 2, theme: 'dark', select: 'fma_large' },
  { file: 'mobile-dark.png', width: 390, height: 844, scale: 3, theme: 'dark', mobile: true },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class Cdp {
  #id = 0
  #pending = new Map()
  constructor(ws) {
    this.ws = ws
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      const p = m.id && this.#pending.get(m.id)
      if (!p) return
      this.#pending.delete(m.id)
      if (m.error) p.reject(new Error(`${m.error.message} (${p.method})`))
      else p.resolve(m.result)
    }
  }
  send(method, params = {}) {
    const id = ++this.#id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject, method }))
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  /** Polls `expression` until it is truthy (a navigation in between just means another try). */
  async waitFor(expression, timeout = 20_000) {
    const end = Date.now() + timeout
    for (;;) {
      try {
        const v = await this.eval(expression)
        if (v) return v
      } catch {
        // the page is between documents
      }
      if (Date.now() > end) throw new Error(`timed out waiting for ${expression}`)
      await sleep(200)
    }
  }
  async click(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
}

async function devtoolsPort(profile) {
  const file = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100; i++) {
    if (existsSync(file)) {
      const port = readFileSync(file, 'utf8').split('\n')[0]
      if (port) return port
    }
    await sleep(100)
  }
  throw new Error('Chrome did not open its DevTools port')
}

async function shoot(cdp, s) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: s.scale, mobile: !!s.mobile })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: !!s.mobile, maxTouchPoints: s.mobile ? 5 : 1 })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: s.theme }] })
  // A fresh load, so the layout, theme and pointer queries are the emulated ones from the start.
  await cdp.send('Page.navigate', { url: `${BASE}/?shot=${s.file}#/` })
  await cdp.waitFor(`document.querySelectorAll('.ft-row').length > 10`)
  if (s.select) {
    const at = await cdp.waitFor(`(() => {
      const row = [...document.querySelectorAll('.ft-row')].find((r) => r.textContent.includes(${JSON.stringify(s.select)}))
      if (!row) return null
      const b = row.getBoundingClientRect()
      return { x: b.left + 320, y: b.top + b.height / 2 }
    })()`)
    await cdp.click(at.x, at.y)
  }
  // Away from the rows, so no hover highlight is caught; then let the details panel and live speeds settle.
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s.width - 2, y: 2 })
  await sleep(3000)
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, s.file), Buffer.from(data, 'base64'))
  console.log(`wrote docs/screenshots/${s.file} (${s.width * s.scale}×${s.height * s.scale})`)
}

const profile = mkdtempSync(join(tmpdir(), 'qbw-shots-'))
const chrome = spawn(
  CHROME,
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--lang=zh-CN', 'about:blank'],
  { stdio: 'ignore' },
)
try {
  const port = await devtoolsPort(profile)
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  const cdp = new Cdp(ws)
  // Sign in to the mock and pick Chinese, the README's language, before the app first loads.
  await cdp.send('Page.navigate', { url: `${BASE}/` })
  await cdp.waitFor(`document.readyState === 'complete'`)
  const ok = await cdp.eval(`(async () => {
    localStorage.setItem('qbw.locale', JSON.stringify('zh-CN'))
    const r = await fetch('api/v2/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: ${JSON.stringify(MOCK_LOGIN)} })
    const text = (await r.text()).trim()
    // qBittorrent 5.1+ signs in with an empty 200/204, older versions with "Ok."
    return r.ok && text !== 'Fails.' ? 'ok' : r.status + ' ' + text
  })()`)
  if (ok !== 'ok') throw new Error(`mock sign-in failed: ${ok} (is ${BASE} running pnpm dev:mock?)`)
  for (const s of SHOTS) await shoot(cdp, s)
  ws.close()
} finally {
  chrome.kill()
  await sleep(300)
  rmSync(profile, { recursive: true, force: true })
}
