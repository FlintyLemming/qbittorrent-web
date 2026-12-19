import { batch, createEffect, createMemo, createSignal, onCleanup, type Accessor } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as appApi from '~/api/app'
import { ApiError } from '~/api/http'
import type { Preferences } from '~/api/types'
import { errorText } from '~/lib/errors'
import { loadQbPrefs, saveQbPrefs } from '~/state/qbprefs'
import { setLeaveGuard, type Route } from '~/state/router'
import { confirmDialog } from '~/ui/Dialog'
import { toast } from '~/ui/Toast'
import { isDirect, movedWebUiUrl } from './address'
import { ALL_CHECKS, ALL_FIELDS, fieldById, groupsOf, type GroupId } from './groups'
import {
  assess,
  buildAllows,
  extraPresent,
  initialDraft,
  isEnabled,
  isPresent,
  isWriteOnly,
  type Build,
  type Draft,
  type Edit,
  type FieldDef,
  type FieldError,
  type Section,
} from './model'
import { st } from './strings'

export interface ResolvedOpt {
  value: string
  label: string
}

export type SaveResult = 'saved' | 'nothing' | 'invalid' | 'cancelled' | 'failed'

const copy = (d: Draft): Draft => Object.fromEntries(Object.entries(d).map(([k, e]) => [k, { on: e.on, text: e.text }]))
const same = (a: Edit | undefined, b: Edit | undefined) => !!a && !!b && a.on === b.on && a.text === b.text

/**
 * The settings form: the server's preferences, the user's edits (kept across groups, like qBittorrent's options dialog,
 * which saves every page at once), what changed, what is invalid, and saving. Must be created inside a component.
 */
export function createSettingsState(group: Accessor<GroupId>) {
  /**
   * The preferences the form was loaded (or last saved) with: its baseline. A copy of its own, never qbPrefs(), which
   * other parts reload at any time (the global speed-limit dialog): what counts as changed must not move under the user.
   */
  const [prefs, setPrefs] = createSignal<Preferences | null>(null)
  const [phase, setPhase] = createSignal<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = createSignal('')
  const [draft, setDraft] = createStore<Draft>({})
  const [initial, setInitial] = createSignal<Draft>({})
  const [saving, setSaving] = createSignal(false)
  const [saveError, setSaveError] = createSignal('')
  /** A save was refused for invalid fields: the banner counts them until they are fixed. */
  const [attempted, setAttempted] = createSignal(false)

  const assessment = createMemo(() => {
    const p = prefs()
    if (!p) return { changed: new Set<string>(), errors: new Map<string, FieldError>(), payload: {} as Preferences }
    return assess(ALL_FIELDS, ALL_CHECKS, p, initial(), draft)
  })
  const changed = createMemo(() => assessment().changed)
  const errors = createMemo(() => assessment().errors)
  const dirty = () => changed().size > 0
  const dirtyGroups = createMemo(() => groupsOf(changed()))

  /** Puts the server's values in, keeping edits made meanwhile (`keep` holds the draft as it was when a save began). */
  function adopt(p: Preferences, keep?: Draft): void {
    const next = initialDraft(ALL_FIELDS, p)
    // A store writes into the objects it holds: the draft gets copies, or editing it would edit `initial` too.
    const merged = copy(next)
    if (keep) for (const [id, e] of Object.entries(draft)) if (!same(e, keep[id]) && next[id]) merged[id] = { on: e.on, text: e.text }
    batch(() => {
      setPrefs(p)
      setInitial(next)
      setDraft(reconcile(merged))
    })
  }

  /** The server's libtorrent and platform: some settings do nothing on some builds, and stay hidden there. */
  const [build, setBuild] = createSignal<Build | null>(null)
  let buildAsked: Promise<Build | null> | null = null
  /** Asked once (a build does not change while qBittorrent runs); not knowing it shows every setting. */
  const loadBuild = (): Promise<Build | null> =>
    (buildAsked ??= Promise.resolve()
      .then(() => appApi.buildInfo())
      .then(
        (b): Build => ({ libtorrent: b.libtorrent, platform: b.platform }),
        () => {
          buildAsked = null
          return null
        },
      ))

  let loadSeq = 0
  async function load(): Promise<void> {
    const mine = ++loadSeq
    setPhase('loading')
    setLoadError('')
    try {
      // Fresh from the server: another client, or qBittorrent itself, may have changed them since sign-in.
      const [p, b] = await Promise.all([loadQbPrefs(true), loadBuild()])
      if (mine !== loadSeq) return
      batch(() => {
        setBuild(b)
        adopt(p)
        setPhase('ready')
      })
    } catch (e) {
      if (mine !== loadSeq) return
      batch(() => {
        setLoadError(errorText(e))
        setPhase('error')
      })
    }
  }

  const get = (id: string): Edit | undefined => draft[id]
  const defOf = (id: string): FieldDef | undefined => (draft[id] ? fieldById(id) : undefined)

  function set(id: string, patch: Partial<Edit>): void {
    setDraft(id, patch)
    setSaveError('')
  }

  function revert(): void {
    batch(() => {
      setDraft(reconcile(copy(initial())))
      setAttempted(false)
      setSaveError('')
    })
  }

  // Network interfaces for the advanced page, asked for only when it is shown and the server has the setting. Plain
  // signals rather than resources: a resource read under the page's <Suspense> would blank the whole page meanwhile.
  const [ifaces, setIfaces] = createSignal<{ name: string; value: string }[]>([])
  const [addrs, setAddrs] = createSignal<string[]>([])
  const wantIfaces = () => group() === 'advanced' && !!prefs() && 'current_network_interface' in prefs()!
  let ifacesAsked = false
  createEffect(() => {
    if (!wantIfaces() || ifacesAsked) return
    ifacesAsked = true
    appApi.networkInterfaces().then(setIfaces, () => (ifacesAsked = false))
  })
  let addrSeq = 0
  createEffect(() => {
    if (!wantIfaces() || !draft.current_interface_address) return
    // The addresses of the interface chosen in the form, not the saved one.
    const iface = draft.current_network_interface?.text ?? ''
    const mine = ++addrSeq
    appApi.networkInterfaceAddresses(iface).then(
      (list) => mine === addrSeq && setAddrs(list),
      () => mine === addrSeq && setAddrs([]),
    )
  })

  function options(def: FieldDef): ResolvedOpt[] {
    let out: ResolvedOpt[]
    if (def.source === 'interfaces')
      out = [{ value: '', label: st('o.iface.any') }, ...ifaces().map((i) => ({ value: i.value, label: i.name || i.value }))]
    else if (def.source === 'addresses')
      out = [
        { value: '', label: st('o.addr.all') },
        { value: '0.0.0.0', label: st('o.addr.ipv4') },
        { value: '::', label: st('o.addr.ipv6') },
        ...addrs().map((a) => ({ value: a, label: a })),
      ]
    else {
      const raw = prefs()?.[def.id]
      const list = typeof def.options === 'function' ? def.options(raw) : def.options ?? []
      out = list.map((o) => ({ value: o.value, label: st(o.label) }))
    }
    // A value this UI does not know (a newer qBittorrent's, an interface that is gone) stays choosable as it is.
    const cur = draft[def.id]?.text
    if (cur !== undefined && !out.some((o) => o.value === cur)) out.push({ value: cur, label: cur })
    return out
  }

  // Leaving with unsaved edits: the app's own links and Back / Forward ask; reloading or closing the tab gets the
  // browser's question. Moves that keep this page (another group, the 设置 tab) pass: the edits stay in the form. Set
  // only while there is something to lose, so the router lets Back / Forward through untouched otherwise.
  const guard = (to: Route): Promise<boolean> | boolean => {
    if (to.name === 'settings' || !dirty()) return true
    return confirmDialog({
      title: st('leave_title'),
      message: st('leave_msg', { n: changed().size }),
      okText: st('leave_ok'),
      danger: true,
    })
  }
  createEffect(() => setLeaveGuard(dirty() ? guard : null))
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!dirty()) return
    e.preventDefault()
    e.returnValue = ''
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  onCleanup(() => {
    loadSeq++
    setLeaveGuard(null)
    window.removeEventListener('beforeunload', onBeforeUnload)
  })

  async function confirmRisky(payload: Preferences, p: Preferences): Promise<boolean> {
    // Only when what is served changes: a path edited while the alternative WebUI stays off changes nothing yet.
    const altOn = ('alternative_webui_enabled' in payload ? payload.alternative_webui_enabled : p.alternative_webui_enabled) === true
    if ('alternative_webui_enabled' in payload || (altOn && 'alternative_webui_path' in payload)) {
      const ok = await confirmDialog({ title: st('alt_confirm_title'), message: st('alt_confirm_msg'), okText: st('continue_save') })
      if (!ok) return false
    }
    const url = movedWebUiUrl(payload, p, location)
    if (url) {
      const ok = await confirmDialog({ title: st('addr_confirm_title'), message: st('addr_confirm_msg', { url }), okText: st('continue_save') })
      if (!ok) return false
    }
    return true
  }

  /** After the WebUI moved: follow it when talking to qBittorrent directly, else say the proxy needs the change too. */
  function followMove(payload: Preferences, before: Preferences): void {
    const url = movedWebUiUrl(payload, before, location)
    if (!url) return
    // Back on this page there (the address in the question leaves the route out).
    if (isDirect(location, before)) setTimeout(() => location.assign(url + location.hash), 1000)
    else toast.info(st('addr_proxy'))
  }

  /** A confirmation is up: a second Save (Enter, Ctrl+S) waits for its answer instead of asking again. */
  let asking = false
  async function save(): Promise<SaveResult> {
    const p = prefs()
    if (!p || saving() || asking) return 'nothing'
    const a = assessment()
    if (a.errors.size > 0) {
      setAttempted(true)
      return 'invalid'
    }
    if (a.changed.size === 0) return 'nothing'
    const payload = a.payload
    asking = true
    const go = await confirmRisky(payload, p).finally(() => (asking = false))
    if (!go) return 'cancelled'
    const snapshot = copy(draft)
    setSaving(true)
    setSaveError('')
    try {
      await saveQbPrefs(payload)
    } catch (e) {
      // A new port or protocol can cut the answer off: qBittorrent took the change, follow it.
      if (e instanceof ApiError && e.status === 0 && movedWebUiUrl(payload, p, location)) {
        // Taken as sent: the form is clean again, so following the move does not get the browser's "leave?" question.
        batch(() => {
          adopt({ ...p, ...payload }, snapshot)
          setAttempted(false)
          setSaving(false)
        })
        followMove(payload, p)
        return 'saved'
      }
      setSaveError(st('save_failed', { msg: errorText(e) }))
      setSaving(false)
      return 'failed'
    }
    // Read back what the server made of it (a port of 0, a trimmed list), falling back to what was sent.
    const fresh = await loadQbPrefs(true).catch(() => ({ ...p, ...payload }))
    batch(() => {
      adopt(fresh, snapshot)
      setAttempted(false)
      setSaving(false)
    })
    toast.success(st('saved'))
    followMove(payload, p)
    return 'saved'
  }

  return {
    phase,
    loadError,
    prefs,
    load,
    edit: get,
    set,
    revert,
    save,
    saving,
    saveError,
    attempted,
    changed,
    errors,
    dirty,
    dirtyGroups,
    options,
    present: (def: FieldDef): boolean => {
      const p = prefs()
      return !!p && isPresent(def, p) && buildAllows(def, build())
    },
    /** The server has what this section draws itself. */
    extraShown: (s: Section): boolean => {
      const p = prefs()
      return !!p && extraPresent(s, p)
    },
    enabled: (def: FieldDef): boolean => isEnabled(def, get, defOf),
    writeOnly: (def: FieldDef): boolean => {
      const p = prefs()
      return !!p && isWriteOnly(def, p)
    },
  }
}

export type SettingsState = ReturnType<typeof createSettingsState>
