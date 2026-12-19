import { describe, expect, it } from 'vitest'
import type { Category } from '~/api/types'
import {
  addOutcome,
  addOutcomeMessage,
  autoSavePath,
  defaultForm,
  emptyMemory,
  manualSavePath,
  parseAddResult,
  toAddOptions,
  validMemory,
} from '~/pages/torrents/dialogs/addForm'

const cats: Record<string, Category> = {
  tv: { name: 'tv', savePath: '/mnt/tv' },
  films: { name: 'films', savePath: '' },
}

const prefs = {
  auto_tmm_enabled: true,
  save_path: '/dl',
  temp_path_enabled: true,
  temp_path: '/dl/incomplete',
  torrent_content_layout: 'Subfolder',
  torrent_stop_condition: 'MetadataReceived',
  add_stopped_enabled: true,
  add_to_top_of_queue: true,
  use_category_paths_in_manual_mode: false,
}

describe('add form defaults', () => {
  it("takes the server's preferences", () => {
    const f = defaultForm(prefs, emptyMemory(), cats)
    expect(f).toMatchObject({
      autoTMM: true,
      savePath: '/dl',
      useDownloadPath: true,
      downloadPath: '/dl/incomplete',
      category: '',
      contentLayout: 'Subfolder',
      stopCondition: 'MetadataReceived',
      start: false,
      topOfQueue: true,
      skipChecking: false,
    })
  })

  it('falls back sensibly without preferences, and reads the pre-5.0 "start paused"', () => {
    const f = defaultForm(null, emptyMemory(), {})
    expect(f).toMatchObject({ autoTMM: false, savePath: '', contentLayout: 'Original', stopCondition: 'None', start: true })
    expect(defaultForm({ start_paused_enabled: true }, emptyMemory(), {}).start).toBe(false)
    expect(defaultForm({ torrent_content_layout: 'Weird' }, emptyMemory(), {}).contentLayout).toBe('Original')
  })

  it('remembers the category (while it exists) and the download order', () => {
    const memory = { ...emptyMemory(), category: 'tv', sequential: true, firstLast: true }
    expect(defaultForm(prefs, memory, cats)).toMatchObject({ category: 'tv', sequential: true, firstLast: true })
    expect(defaultForm(prefs, { ...memory, category: 'gone' }, cats).category).toBe('')
    expect(validMemory(emptyMemory())).toBe(true)
    expect(validMemory({ category: 1 } as never)).toBe(false)
  })

  it("puts the category's path in the manual path only when the server says so", () => {
    expect(manualSavePath(prefs, cats, 'tv')).toBe('/dl')
    expect(manualSavePath({ ...prefs, use_category_paths_in_manual_mode: true }, cats, 'tv')).toBe('/mnt/tv')
    expect(autoSavePath(prefs, cats, 'tv')).toBe('/mnt/tv')
    expect(autoSavePath(prefs, cats, 'films')).toBe('/dl/films')
    expect(autoSavePath(prefs, cats, '')).toBe('/dl')
  })
})

describe('toAddOptions', () => {
  const file = new File(['x'], 'a.torrent')
  const base = () => ({ ...defaultForm(null, emptyMemory(), {}), savePath: '/dl' })

  it('builds the request for links and files', () => {
    const r = toAddOptions({ ...base(), category: 'tv', tags: ['a', 'b'] }, { urls: ['magnet:?x', 'http://y'], files: [file] })
    expect(r).toEqual({
      options: {
        autoTMM: false,
        category: 'tv',
        tags: ['a', 'b'],
        contentLayout: 'Original',
        stopped: false,
        skip_checking: false,
        sequentialDownload: false,
        firstLastPiecePrio: false,
        addToTopOfQueue: false,
        urls: 'magnet:?x\nhttp://y',
        torrents: [file],
        savepath: '/dl',
        useDownloadPath: false,
        stopCondition: 'None',
      },
    })
  })

  it('leaves the paths to the server under automatic management', () => {
    const r = toAddOptions({ ...base(), autoTMM: true, useDownloadPath: true, downloadPath: '/x' }, { urls: ['h'], files: [] })
    expect(r).toHaveProperty('options')
    if (!('options' in r)) return
    expect(r.options.savepath).toBeUndefined()
    expect(r.options.useDownloadPath).toBeUndefined()
    expect(r.options.downloadPath).toBeUndefined()
  })

  it('renames only a single torrent, and sends the stop condition only for started ones', () => {
    const one = toAddOptions({ ...base(), rename: ' New ' }, { urls: ['h'], files: [] })
    const two = toAddOptions({ ...base(), rename: 'New' }, { urls: ['h', 'i'], files: [] })
    expect('options' in one && one.options.rename).toBe('New')
    expect('options' in two && two.options.rename).toBeUndefined()
    const stopped = toAddOptions({ ...base(), start: false, stopCondition: 'FilesChecked' }, { urls: ['h'], files: [] })
    expect('options' in stopped && stopped.options).toMatchObject({ stopped: true })
    expect('options' in stopped && stopped.options.stopCondition).toBeUndefined()
  })

  it('converts limits (KiB/s → bytes/s) and share limits, and names bad fields', () => {
    const share = { ...base().share, mode: 'custom' as const, ratioOn: true, ratio: '2' }
    const r = toAddOptions({ ...base(), dlLimit: '100', upLimit: '', share }, { urls: ['h'], files: [] })
    expect('options' in r && r.options).toMatchObject({ dlLimit: 102400, ratioLimit: 2, seedingTimeLimit: -1, inactiveSeedingTimeLimit: -1 })
    expect('options' in r && r.options.upLimit).toBeUndefined()
    expect(toAddOptions({ ...base(), dlLimit: 'x' }, { urls: ['h'], files: [] })).toEqual({ error: 'dl_limit' })
    expect(toAddOptions({ ...base(), upLimit: '-5' }, { urls: ['h'], files: [] })).toEqual({ error: 'ul_limit' })
    expect(toAddOptions({ ...base(), share: { ...share, ratio: 'x' } }, { urls: ['h'], files: [] })).toEqual({ error: 'ratio' })
    expect(toAddOptions(base(), { urls: [], files: [] })).toEqual({ error: 'nothing' })
  })

  it('sends the share-limit action and mode (API 2.12 / 2.15.3) only when chosen, and not with "no limit"', () => {
    const opts = (share: Partial<ReturnType<typeof base>['share']>) => {
      const r = toAddOptions({ ...base(), share: { ...base().share, ...share } }, { urls: ['h'], files: [] })
      return 'options' in r ? r.options : null
    }
    expect(opts({})).not.toHaveProperty('shareLimitAction')
    expect(opts({})).not.toHaveProperty('shareLimitsMode')
    // With the global limits: the action alone, no limits.
    const global = opts({ action: 'Remove', limitsMode: 'MatchAll' })
    expect(global).toMatchObject({ shareLimitAction: 'Remove', shareLimitsMode: 'MatchAll' })
    expect(global).not.toHaveProperty('ratioLimit')
    expect(opts({ mode: 'custom', ratioOn: true, ratio: '1.5', action: 'EnableSuperSeeding' })).toMatchObject({
      ratioLimit: 1.5,
      shareLimitAction: 'EnableSuperSeeding',
    })
    expect(opts({ mode: 'unlimited', action: 'Stop' })).not.toHaveProperty('shareLimitAction')
  })
})

describe('parseAddResult', () => {
  it('reads "Ok." / "Fails." of servers before Web API 2.14', () => {
    expect(parseAddResult('Ok.')).toEqual({ ok: true })
    expect(parseAddResult('')).toEqual({ ok: true })
    expect(parseAddResult('Fails.')).toEqual({ ok: false })
  })

  it('reads the JSON counts of Web API 2.14+ (added, refused, still being fetched)', () => {
    const json = (s: number, f: number, p: number) =>
      JSON.stringify({ success_count: s, failure_count: f, pending_count: p, added_torrent_ids: [] })
    expect(parseAddResult(json(2, 1, 0))).toEqual({ ok: true, added: 2, failed: 1, pending: 0 })
    expect(parseAddResult(json(0, 0, 1))).toEqual({ ok: true, added: 0, failed: 0, pending: 1 })
    expect(parseAddResult(json(0, 3, 0))).toEqual({ ok: false, added: 0, failed: 3, pending: 0 })
    expect(parseAddResult('{"success_count":1}')).toEqual({ ok: true, added: 1, failed: 0, pending: 0 })
    expect(parseAddResult('{not json')).toEqual({ ok: true })
  })
})

describe('the message after adding', () => {
  it('takes "Ok." as everything sent added, and the counts as they come', () => {
    expect(addOutcome({ ok: true }, 3)).toEqual({ added: 3, failed: 0, pending: 0 })
    expect(addOutcome({ ok: true, added: 1, failed: 2, pending: 1 }, 4)).toEqual({ added: 1, failed: 2, pending: 1 })
  })

  it('says what was added, what is still on its way and what was refused', () => {
    expect(addOutcomeMessage({ added: 3, failed: 0, pending: 0 })).toEqual({ text: '已添加 3 个种子', tone: 'success' })
    expect(addOutcomeMessage({ added: 2, failed: 1, pending: 0 })).toEqual({
      text: '已添加 2 个种子，1 个未能添加（可能已存在）',
      tone: 'info',
    })
    expect(addOutcomeMessage({ added: 0, failed: 0, pending: 2 })).toEqual({ text: '2 个种子正在获取中，完成后自动添加', tone: 'info' })
    expect(addOutcomeMessage({ added: 1, failed: 1, pending: 2 }).text).toBe('已添加 1 个种子，另有 2 个正在获取中，1 个未能添加（可能已存在）')
  })
})
