import { cleanup, fireEvent, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Category, Torrent } from '~/api/types'

const m = vi.hoisted(() => {
  const names = [
    'add', 'remove', 'setLocation', 'rename', 'setCategory', 'createTags', 'addTags', 'removeTags', 'downloadLimits',
    'uploadLimits', 'setDownloadLimit', 'setUploadLimit', 'setShareLimits', 'createCategory', 'editCategory',
    'removeCategories', 'deleteTags',
  ]
  return {
    api: Object.fromEntries(names.map((n) => [n, vi.fn(async () => 'Ok.')])) as Record<string, Mock>,
    state: {
      torrents: {} as Record<string, Torrent>,
      categories: {} as Record<string, Category>,
      tags: [] as string[],
      server: { queueing: false, use_alt_speed_limits: false, use_subcategories: false, dl_rate_limit: 0, up_rate_limit: 0 },
    },
    syncNow: vi.fn(async () => {}),
    prefs: {} as Record<string, unknown>,
    saveQbPrefs: vi.fn(async (_c: Record<string, unknown>) => {}),
    loadQbPrefs: vi.fn(async (_fresh?: boolean): Promise<Record<string, unknown>> => ({})),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    post: vi.fn(async (_path: string, _params?: Record<string, unknown>) => ''),
  }
})

vi.mock('~/api/torrents', () => m.api)
vi.mock('~/state/sync', () => ({
  sync: m.state,
  subcategoriesOn: () => !!m.state.server.use_subcategories,
  syncNow: m.syncNow,
  torrentByHash: (h: string) => m.state.torrents[h],
  tagList: () => [...m.state.tags].sort(),
  categoryList: () => Object.values(m.state.categories),
}))
vi.mock('~/state/qbprefs', () => ({
  qbPrefs: () => m.prefs,
  loadQbPrefs: m.loadQbPrefs,
  pref: <T,>(k: string, f: T): T => (m.prefs[k] ?? f) as T,
  saveQbPrefs: m.saveQbPrefs,
}))
vi.mock('~/ui/Toast', () => ({ toast: m.toast }))
// Only the category dialog posts on its own (a download path back to the global setting, Web API 2.16.2).
vi.mock('~/api/http', async (orig) => ({ ...(await orig<object>()), post: m.post }))

import { ApiError } from '~/api/http'
import { setApiVersion } from '~/api/version'
import {
  confirmDelete,
  confirmDeleteTags,
  openAddDialog,
  openCategoryDialog,
  openCreateTagDialog,
  openGlobalLimitDialog,
  openLocationDialog,
  openSetCategoryDialog,
  openShareLimitsDialog,
  openTagsDialog,
  openTorrentLimitDialog,
} from '~/pages/torrents/actions'

const HASH = 'c9e15763f722f23e98a29decdfae341b98d53056'

const tor = (hash: string, p: Partial<Torrent> = {}): Torrent =>
  ({
    hash,
    name: `T ${hash}`,
    state: 'downloading',
    save_path: '/dl',
    category: '',
    tags: '',
    auto_tmm: false,
    dl_limit: 0,
    up_limit: 0,
    ratio_limit: -2,
    seeding_time_limit: -2,
    inactive_seeding_time_limit: -2,
    ...p,
  }) as Torrent

const dialog = () => screen.findByRole('dialog')
const ok = (name: string | RegExp = '确定') => screen.getByRole('button', { name })

beforeEach(() => {
  localStorage.clear()
  m.prefs = { save_path: '/dl', auto_tmm_enabled: false, torrent_content_layout: 'Original' }
  m.state.torrents = { a: tor('a', { tags: 'x' }), b: tor('b', { tags: 'x, y' }) }
  m.state.categories = { tv: { name: 'tv', savePath: '/mnt/tv' } }
  m.state.tags = ['x', 'y']
  m.state.server.use_alt_speed_limits = false
  for (const f of Object.values(m.api)) f.mockImplementation(async () => 'Ok.')
  m.loadQbPrefs.mockImplementation(async () => m.prefs)
})
afterEach(async () => {
  setApiVersion('2.11.0')
  // Close what a test left open, so its root is disposed (an open add dialog takes the next test's input).
  for (const btn of screen.queryAllByRole('button', { name: '取消' })) fireEvent.click(btn)
  await new Promise((r) => setTimeout(r, 0))
  cleanup()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('add dialog', () => {
  it('shows what the links name and adds them with the options', async () => {
    // Pasted text keeps only its links.
    const done = openAddDialog({ urls: `see magnet:?xt=urn:btih:${HASH}&dn=Big+Buck+Bunny&xl=1048576 here` })
    const dlg = await dialog()
    const links = within(dlg).getByRole('textbox', { name: '种子链接' }) as HTMLTextAreaElement
    expect(links.value).toBe(`magnet:?xt=urn:btih:${HASH}&dn=Big+Buck+Bunny&xl=1048576`)
    expect(within(dlg).getByText('Big Buck Bunny')).toBeTruthy()
    fireEvent.input(links, { target: { value: links.value + '\nnot a link' } })
    expect(within(dlg).getByText('1.00 MiB')).toBeTruthy()
    expect(within(dlg).getByText('有 1 行无法识别，添加时将忽略')).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('checkbox', { name: '按顺序下载' }))
    fireEvent.click(ok('添加'))
    await done
    expect(m.api.add).toHaveBeenCalledTimes(1)
    expect(m.api.add.mock.calls[0]![0]).toMatchObject({
      urls: `magnet:?xt=urn:btih:${HASH}&dn=Big+Buck+Bunny&xl=1048576`,
      savepath: '/dl',
      sequentialDownload: true,
      autoTMM: false,
      stopped: false,
    })
    expect(m.toast.success).toHaveBeenCalledWith('已添加 1 个种子')
    expect(m.syncNow).toHaveBeenCalled()
    // The download order is remembered.
    expect(JSON.parse(localStorage.getItem('qbw.actions.add')!)).toMatchObject({ sequential: true })
  })

  it('marks a torrent that is already in the list', async () => {
    m.state.torrents[HASH] = tor(HASH)
    void openAddDialog({ urls: HASH })
    expect(within(await dialog()).getByText('已存在')).toBeTruthy()
  })

  it('reads dropped .torrent files and sends them', async () => {
    const pieces = '6:pieces20:' + 'a'.repeat(20)
    const bytes = `d4:infod6:lengthi2048e4:name8:demo.iso12:piece lengthi16384e${pieces}ee`
    const file = new File([bytes], 'demo.torrent', { type: 'application/x-bittorrent' })
    const done = openAddDialog({ files: [file, new File(['x'], 'notes.txt')] })
    const dlg = await dialog()
    await within(dlg).findByText('demo.iso')
    expect(within(dlg).getByText('2.0 KiB · 1 个文件')).toBeTruthy()
    expect(within(dlg).getByText('已忽略 1 个不是 .torrent 的文件')).toBeTruthy()
    fireEvent.click(ok('添加'))
    await done
    expect(m.api.add.mock.calls[0]![0].torrents).toEqual([file])
  })

  it('keeps the dialog open with the reason when nothing could be added', async () => {
    m.api.add.mockResolvedValueOnce('Fails.')
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    fireEvent.click(ok('添加'))
    await within(dlg).findByText('没有添加任何种子：它们可能已在列表中，或链接无效。')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(m.toast.success).not.toHaveBeenCalled()
  })

  it('takes a "Fails." sent with an error status as "nothing added" too', async () => {
    m.api.add.mockRejectedValueOnce(new ApiError(409, 'Fails.'))
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    fireEvent.click(ok('添加'))
    await within(dlg).findByText('没有添加任何种子：它们可能已在列表中，或链接无效。')
    expect(m.toast.success).not.toHaveBeenCalled()
  })

  it('marks an option that is not valid on its field, and sends nothing', async () => {
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    fireEvent.click(within(dlg).getByRole('button', { name: '更多选项' }))
    const dl = within(dlg).getByRole('textbox', { name: '下载速度限制' })
    fireEvent.input(dl, { target: { value: 'fast' } })
    fireEvent.click(ok('添加'))
    await within(dlg).findByText('速度限制须为不小于 0 的数字（KiB/s）')
    expect(dl.getAttribute('aria-invalid')).toBe('true')
    expect(m.api.add).not.toHaveBeenCalled()
    fireEvent.input(dl, { target: { value: '512' } })
    expect(dl.getAttribute('aria-invalid')).toBeNull()
  })

  it('shows subcategories by their full name', async () => {
    m.state.server.use_subcategories = true
    m.state.categories = { Linux: { name: 'Linux', savePath: '' }, 'Linux/Ubuntu': { name: 'Linux/Ubuntu', savePath: '' } }
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    const options = [...(within(dlg).getByLabelText('分类') as HTMLSelectElement).options].map((o) => o.textContent)
    expect(options).toEqual(['（无分类）', 'Linux', 'Linux/Ubuntu'])
    m.state.server.use_subcategories = false
  })

  it('leaves the save path to the category under automatic management', async () => {
    m.prefs = { ...m.prefs, auto_tmm_enabled: true }
    const done = openAddDialog({ urls: HASH })
    const dlg = await dialog()
    const save = within(dlg).getByRole('combobox', { name: '保存路径' }) as HTMLInputElement
    expect(save.disabled).toBe(true)
    fireEvent.change(within(dlg).getByLabelText('分类'), { target: { value: 'tv' } })
    await waitFor(() => expect(save.value).toBe('/mnt/tv'))
    fireEvent.click(ok('添加'))
    await done
    const sent = m.api.add.mock.calls[0]![0]
    expect(sent).toMatchObject({ autoTMM: true, category: 'tv' })
    expect(sent.savepath).toBeUndefined()
  })
})

describe('add dialog, again', () => {
  it('takes a second drop or paste into the dialog already open', async () => {
    const done = openAddDialog({ urls: HASH })
    const dlg = await dialog()
    await openAddDialog({ urls: 'https://x.org/b.torrent' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect((within(dlg).getByRole('textbox', { name: '种子链接' }) as HTMLTextAreaElement).value).toBe(`${HASH}\nhttps://x.org/b.torrent`)
    fireEvent.click(ok('添加 2 个'))
    await done
    expect(m.api.add.mock.calls[0]![0].urls).toBe(`${HASH}\nhttps://x.org/b.torrent`)
    expect(m.toast.success).toHaveBeenCalledWith('已添加 2 个种子')
  })
})

describe('categories and tags', () => {
  it('creates a category, refusing names qBittorrent would refuse', async () => {
    const done = openCategoryDialog()
    const dlg = await dialog()
    const name = within(dlg).getByRole('textbox', { name: '分类名称' })
    fireEvent.input(name, { target: { value: 'tv' } })
    fireEvent.click(ok('创建'))
    await within(dlg).findByText('已有同名分类')
    fireEvent.input(name, { target: { value: 'films/' } })
    fireEvent.click(ok('创建'))
    await within(dlg).findByText(/分类名称无效/)
    fireEvent.input(name, { target: { value: 'films/hd' } })
    fireEvent.input(within(dlg).getByRole('combobox', { name: '保存路径' }), { target: { value: '/mnt/films' } })
    fireEvent.click(ok('创建'))
    await done
    expect(m.api.createCategory).toHaveBeenCalledWith('films/hd', '/mnt/films', undefined)
  })

  it('edits a category without renaming it, and can turn its download path off', async () => {
    const done = openCategoryDialog('tv')
    const dlg = await dialog()
    expect((within(dlg).getByRole('textbox', { name: '分类名称' }) as HTMLInputElement).disabled).toBe(true)
    // The name field is disabled: the cursor starts in the save path, inside the dialog (so Esc, Enter and Tab work).
    expect(document.activeElement).toBe(within(dlg).getByRole('combobox', { name: '保存路径' }))
    fireEvent.change(within(dlg).getByRole('combobox', { name: '下载路径' }), { target: { value: 'no' } })
    fireEvent.click(ok('保存'))
    await done
    expect(m.api.editCategory).toHaveBeenCalledWith('tv', '/mnt/tv', '')
  })

  it('creates tags from a comma list, and deletes tags after asking', async () => {
    const done = openCreateTagDialog()
    const dlg = await dialog()
    fireEvent.input(within(dlg).getByRole('textbox', { name: '标签' }), { target: { value: 'a, b ,a' } })
    fireEvent.click(ok('创建'))
    await done
    expect(m.api.createTags).toHaveBeenCalledWith(['a', 'b'])
    const del = confirmDeleteTags(['x'])
    fireEvent.click(within(await dialog()).getByRole('button', { name: '删除' }))
    await del
    expect(m.api.deleteTags).toHaveBeenCalledWith(['x'])
  })
})

describe('torrent dialogs', () => {
  it('deletes with "also delete files" and remembers it (servers without a default of their own)', async () => {
    const done = confirmDelete(['a', 'b'])
    const dlg = await dialog()
    expect(within(dlg).getByText('确定要从传输列表中删除这 2 个种子吗？')).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('checkbox', { name: '同时删除内容文件' }))
    expect(within(dlg).getByText('已下载的文件将从磁盘上永久删除，无法恢复。')).toBeTruthy()
    fireEvent.click(ok('删除'))
    await done
    expect(m.api.remove).toHaveBeenCalledWith(['a', 'b'], true)
    expect(localStorage.getItem('qbw.actions.deleteFiles')).toBe('true')
    // Next time it starts ticked.
    void confirmDelete(['a'])
    expect((within(await dialog()).getByRole('checkbox', { name: '同时删除内容文件' }) as HTMLInputElement).checked).toBe(true)
  })

  it("starts from the server's own default (5.0+) over the remembered choice, and says where files go", async () => {
    localStorage.setItem('qbw.actions.deleteFiles', 'false')
    m.prefs = { ...m.prefs, delete_torrent_content_files: true, torrent_content_remove_option: 'MoveToTrash' }
    const done = confirmDelete(['a'])
    const dlg = await dialog()
    const box = within(dlg).getByRole('checkbox', { name: '同时删除内容文件' }) as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(within(dlg).getByText('已下载的文件将被移到回收站。')).toBeTruthy()
    fireEvent.click(box) // this time without the files
    fireEvent.click(ok('删除'))
    await done
    expect(m.api.remove).toHaveBeenCalledWith(['a'], false)
    // The server's default stays in charge: nothing is remembered here.
    expect(localStorage.getItem('qbw.actions.deleteFiles')).toBe('false')
  })

  it('shows why a move failed, and keeps the path typed', async () => {
    m.api.setLocation.mockRejectedValueOnce(new ApiError(409, 'Cannot make save path'))
    const done = openLocationDialog(['a'])
    const dlg = await dialog()
    const field = within(dlg).getByRole('combobox') as HTMLInputElement
    expect(field.value).toBe('/dl')
    fireEvent.input(field, { target: { value: '/nope' } })
    fireEvent.click(ok())
    await within(dlg).findByText('Cannot make save path')
    expect(field.value).toBe('/nope')
    m.api.setLocation.mockResolvedValueOnce('')
    fireEvent.click(ok())
    await done
    expect(m.api.setLocation).toHaveBeenLastCalledWith(['a'], '/nope')
    expect(m.syncNow).toHaveBeenCalled()
  })

  it('starts on the category the torrents are in; Enter in the filter picks the one match instead of sending', async () => {
    m.state.categories = Object.fromEntries(
      ['tv', 'films', 'music', 'books', 'iso', 'games', 'apps', 'docs', 'audio', 'video', 'misc'].map((n) => [n, { name: n, savePath: '' }]),
    )
    m.state.torrents.a = tor('a', { category: 'music' })
    const done = openSetCategoryDialog(['a'])
    const dlg = await dialog()
    const filter = within(dlg).getByRole('searchbox', { name: '筛选分类' })
    fireEvent.input(filter, { target: { value: 'fil' } })
    fireEvent.keyDown(filter, { key: 'Enter' })
    expect(screen.getByRole('dialog')).toBeTruthy() // not sent
    expect((within(dlg).getByRole('radio', { name: /films/ }) as HTMLInputElement).checked).toBe(true)
    expect((filter as HTMLInputElement).value).toBe('')
    fireEvent.keyDown(filter, { key: 'Enter' }) // empty filter: Enter is OK
    await done
    expect(m.api.setCategory).toHaveBeenCalledWith(['a'], 'films')
  })

  it('puts the cursor on the current category when the list is short', async () => {
    m.state.categories = { tv: { name: 'tv', savePath: '' }, films: { name: 'films', savePath: '' } }
    m.state.torrents.a = tor('a', { category: 'tv' })
    void openSetCategoryDialog(['a'])
    const dlg = await dialog()
    expect(document.activeElement).toBe(within(dlg).getByRole('radio', { name: /tv/ }))
  })

  it('sets a category from the list', async () => {
    const done = openSetCategoryDialog(['a'])
    const dlg = await dialog()
    fireEvent.click(within(dlg).getByRole('radio', { name: /tv/ }))
    fireEvent.click(ok())
    await done
    expect(m.api.setCategory).toHaveBeenCalledWith(['a'], 'tv')
  })

  it('edits tags as tri-state boxes and creates new ones', async () => {
    const done = openTagsDialog(['a', 'b'])
    const dlg = await dialog()
    const x = within(dlg).getByRole('checkbox', { name: 'x' }) as HTMLInputElement
    const y = within(dlg).getByRole('checkbox', { name: 'y' }) as HTMLInputElement
    expect([x.checked, x.indeterminate]).toEqual([true, false])
    expect([y.checked, y.indeterminate]).toEqual([false, true])
    fireEvent.click(x) // all → none
    fireEvent.click(y) // some → all
    const field = within(dlg).getByRole('textbox', { name: '新标签' })
    fireEvent.input(field, { target: { value: 'z' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect((within(dlg).getByRole('checkbox', { name: 'z' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(ok())
    await done
    expect(m.api.createTags).toHaveBeenCalledWith(['z'])
    expect(m.api.addTags).toHaveBeenCalledWith(['a', 'b'], ['y', 'z'])
    expect(m.api.removeTags).toHaveBeenCalledWith(['a', 'b'], ['x'])
  })

  it('flips the one tag a filter leaves on Enter, without sending', async () => {
    m.state.tags = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'i9', 'j10', 'x', 'y']
    const done = openTagsDialog(['a'])
    const dlg = await dialog()
    const filter = within(dlg).getByRole('searchbox', { name: '筛选标签' })
    fireEvent.input(filter, { target: { value: 'b' } })
    fireEvent.keyDown(filter, { key: 'Enter' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect((filter as HTMLInputElement).value).toBe('')
    fireEvent.input(filter, { target: { value: 'nothing like it' } })
    fireEvent.keyDown(filter, { key: 'Enter' }) // no match: nothing happens
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.input(filter, { target: { value: '' } })
    fireEvent.keyDown(filter, { key: 'Enter' })
    await done
    expect(m.api.addTags).toHaveBeenCalledWith(['a'], ['b2'])
  })

  it('never calls removeTags with no tags (it would remove them all)', async () => {
    const done = openTagsDialog(['a'])
    const dlg = await dialog()
    fireEvent.click(within(dlg).getByRole('checkbox', { name: 'y' }))
    fireEvent.click(ok())
    await done
    expect(m.api.addTags).toHaveBeenCalledWith(['a'], ['y'])
    expect(m.api.removeTags).not.toHaveBeenCalled()
  })

  it("limits a torrent's speed in KiB/s, starting from the server's value", async () => {
    m.api.downloadLimits.mockResolvedValueOnce({ a: 2048 })
    const done = openTorrentLimitDialog(['a'], 'dl')
    const dlg = await dialog()
    const field = within(dlg).getByRole('textbox', { name: '下载速度限制' }) as HTMLInputElement
    await waitFor(() => expect(field.value).toBe('2'))
    fireEvent.input(field, { target: { value: '100' } })
    fireEvent.click(ok())
    await done
    expect(m.api.setDownloadLimit).toHaveBeenCalledWith(['a'], 102400)
  })

  it("opens the share limits on the torrents' own mode", async () => {
    m.state.torrents.a = tor('a', { ratio_limit: -1, seeding_time_limit: -1, inactive_seeding_time_limit: -1 })
    void openShareLimitsDialog(['a'])
    const dlg = await dialog()
    expect(document.activeElement).toBe(within(dlg).getByRole('radio', { name: '不限制' }))
  })

  it('leaves a torrent limit alone when OK is pressed without typing', async () => {
    m.api.downloadLimits.mockResolvedValueOnce({ a: 1000 }) // not whole KiB/s: shown as 1
    const done = openTorrentLimitDialog(['a'], 'dl')
    const dlg = await dialog()
    await waitFor(() => expect((within(dlg).getByRole('textbox', { name: '下载速度限制' }) as HTMLInputElement).value).toBe('1'))
    fireEvent.click(ok())
    await done
    expect(m.api.setDownloadLimit).not.toHaveBeenCalled()
  })

  it('sets custom share limits', async () => {
    const done = openShareLimitsDialog(['a'])
    const dlg = await dialog()
    fireEvent.click(within(dlg).getByRole('radio', { name: '自定义' }))
    fireEvent.click(within(dlg).getByRole('checkbox', { name: '分享率' }))
    fireEvent.input(within(dlg).getByRole('textbox', { name: '分享率' }), { target: { value: '2.5' } })
    fireEvent.click(ok())
    await done
    // qBittorrent 5.0 shows no action or mode; "Default" goes along (ignored there, required from Web API 2.12).
    expect(within(dlg).queryByLabelText('达到限制后')).toBeNull()
    expect(m.api.setShareLimits).toHaveBeenCalledWith(['a'], 2.5, -1, -1, { action: 'Default', mode: 'Default' })
  })

  it('does not rewrite a global limit that is not whole KiB/s when only the other one changed', async () => {
    m.prefs = { ...m.prefs, up_limit: 1000, alt_up_limit: 0 }
    const done = openGlobalLimitDialog('ul')
    const dlg = await dialog()
    const alt = (await within(dlg).findByRole('textbox', { name: '备用' })) as HTMLInputElement
    expect((within(dlg).getByRole('textbox', { name: '常规' }) as HTMLInputElement).value).toBe('1')
    fireEvent.input(alt, { target: { value: '8' } })
    fireEvent.click(ok())
    await done
    expect(m.saveQbPrefs).toHaveBeenCalledWith({ alt_up_limit: 8192 })
  })

  it('says when the global limits cannot be loaded, and loads them again on Retry', async () => {
    m.prefs = { ...m.prefs, dl_limit: 2048, alt_dl_limit: 0 }
    m.loadQbPrefs.mockRejectedValueOnce(new ApiError(0, 'down'))
    const done = openGlobalLimitDialog('dl')
    const dlg = await dialog()
    await within(dlg).findByText('无法读取速度限制')
    expect(within(dlg).getByText('无法连接到 qBittorrent')).toBeTruthy()
    expect((ok() as HTMLButtonElement).disabled).toBe(true) // nothing to save yet
    fireEvent.click(within(dlg).getByRole('button', { name: '重试' }))
    const normal = (await within(dlg).findByRole('textbox', { name: '常规' })) as HTMLInputElement
    expect(normal.value).toBe('2')
    fireEvent.click(ok())
    await done
    expect(m.saveQbPrefs).toHaveBeenCalledWith({})
  })

  it('saves only the global limits that changed, and says which is in force', async () => {
    m.prefs = { ...m.prefs, dl_limit: 102400, alt_dl_limit: 0 }
    m.state.server.use_alt_speed_limits = true
    const done = openGlobalLimitDialog('dl')
    const dlg = await dialog()
    const alt = (await within(dlg).findByRole('textbox', { name: '备用' })) as HTMLInputElement
    expect((within(dlg).getByRole('textbox', { name: '常规' }) as HTMLInputElement).value).toBe('100')
    expect(within(dlg).getByText('当前使用备用速度限制。留空或 0 表示不限制。')).toBeTruthy()
    fireEvent.input(alt, { target: { value: '50' } })
    fireEvent.click(ok())
    await done
    expect(m.saveQbPrefs).toHaveBeenCalledWith({ alt_dl_limit: 51200 })
    expect(m.syncNow).toHaveBeenCalled()
  })
})

describe('qBittorrent 5.2 / 5.3 (Web API 2.12+, 2.16.2)', () => {
  const select = (dlg: HTMLElement, label: string) => within(dlg).getByLabelText(label) as HTMLSelectElement

  it("starts the share limits from the torrents' own action and mode, and keeps them when only the ratio changes", async () => {
    setApiVersion('2.16.2')
    m.state.torrents.a = tor('a', { ratio_limit: 2, seeding_time_limit: -1, inactive_seeding_time_limit: -1, share_limit_action: 'Remove', share_limits_mode: 'MatchAll' })
    const done = openShareLimitsDialog(['a'])
    const dlg = await dialog()
    expect(select(dlg, '模式').value).toBe('MatchAll')
    expect(select(dlg, '达到限制后').value).toBe('Remove')
    expect([...select(dlg, '达到限制后').options].map((o) => o.textContent)).toEqual([
      '默认',
      '停止种子',
      '删除种子',
      '删除种子及其内容文件',
      '为种子启用超级做种',
    ])
    fireEvent.input(within(dlg).getByRole('textbox', { name: '分享率' }), { target: { value: '3' } })
    fireEvent.click(ok())
    await done
    expect(m.api.setShareLimits).toHaveBeenCalledWith(['a'], 3, -1, -1, { action: 'Remove', mode: 'MatchAll' })
  })

  it('sets the action with the global limits, and keeps it (disabled) with no limit', async () => {
    setApiVersion('2.16.2')
    const done = openShareLimitsDialog(['a'])
    const dlg = await dialog()
    fireEvent.change(select(dlg, '达到限制后'), { target: { value: 'EnableSuperSeeding' } })
    fireEvent.click(within(dlg).getByRole('radio', { name: '不限制' }))
    expect(select(dlg, '达到限制后').disabled).toBe(true)
    expect(select(dlg, '模式').disabled).toBe(true)
    fireEvent.click(within(dlg).getByRole('radio', { name: '使用全局设置' }))
    expect(select(dlg, '达到限制后').disabled).toBe(false)
    fireEvent.click(ok())
    await done
    expect(m.api.setShareLimits).toHaveBeenCalledWith(['a'], -2, -2, -2, { action: 'EnableSuperSeeding', mode: 'Default' })
  })

  it('starts torrents with different actions from "Default"', async () => {
    setApiVersion('2.16.2')
    m.state.torrents.a = tor('a', { share_limit_action: 'Remove', share_limits_mode: 'MatchAny' })
    m.state.torrents.b = tor('b', { share_limit_action: 'Stop', share_limits_mode: 'MatchAny' })
    void openShareLimitsDialog(['a', 'b'])
    const dlg = await dialog()
    expect(select(dlg, '达到限制后').value).toBe('Default')
    expect(select(dlg, '模式').value).toBe('MatchAny')
  })

  it('shows the action from Web API 2.12 and the mode from 2.15.3', async () => {
    setApiVersion('2.12.1')
    m.state.torrents.a = tor('a', { share_limit_action: 'Stop', share_limits_mode: 'MatchAll' })
    const done = openShareLimitsDialog(['a'])
    const dlg = await dialog()
    expect(select(dlg, '达到限制后').value).toBe('Stop')
    expect(within(dlg).queryByLabelText('模式')).toBeNull()
    fireEvent.click(ok())
    await done
    // No mode on this server: "Default", which it ignores.
    expect(m.api.setShareLimits).toHaveBeenCalledWith(['a'], -2, -2, -2, { action: 'Stop', mode: 'Default' })
  })

  it('calls "skip hash check" seed mode on Web API 2.16, as qBittorrent 5.3 does', async () => {
    setApiVersion('2.16.2')
    const done = openAddDialog({ urls: HASH })
    const dlg = await dialog()
    expect(within(dlg).queryByRole('checkbox', { name: '跳过哈希校验' })).toBeNull()
    const seed = within(dlg).getByRole('checkbox', { name: '做种模式' })
    expect(seed.getAttribute('aria-describedby')).toBeTruthy()
    fireEvent.click(seed)
    fireEvent.click(ok('添加'))
    await done
    expect(m.api.add.mock.calls[0]![0]).toMatchObject({ skip_checking: true })
  })

  it('keeps "skip hash check" before Web API 2.16, without the action and mode', async () => {
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    expect(within(dlg).getByRole('checkbox', { name: '跳过哈希校验' })).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('button', { name: '更多选项' }))
    expect(within(dlg).queryByLabelText('达到限制后')).toBeNull()
  })

  it('adds with a share-limit action and mode chosen under "more options"', async () => {
    setApiVersion('2.16.2')
    const done = openAddDialog({ urls: HASH })
    const dlg = await dialog()
    fireEvent.click(within(dlg).getByRole('button', { name: '更多选项' }))
    fireEvent.click(within(dlg).getByRole('radio', { name: '自定义' }))
    fireEvent.click(within(dlg).getByRole('checkbox', { name: '分享率' }))
    fireEvent.input(within(dlg).getByRole('textbox', { name: '分享率' }), { target: { value: '2' } })
    fireEvent.change(select(dlg, '达到限制后'), { target: { value: 'Stop' } })
    fireEvent.change(select(dlg, '模式'), { target: { value: 'MatchAll' } })
    fireEvent.click(ok('添加'))
    await done
    expect(m.api.add.mock.calls[0]![0]).toMatchObject({ ratioLimit: 2, shareLimitAction: 'Stop', shareLimitsMode: 'MatchAll' })
  })

  it('says which torrents were added and which were not (Web API 2.14 counts)', async () => {
    setApiVersion('2.16.2')
    m.api.add.mockResolvedValueOnce('{"success_count":1,"failure_count":1,"pending_count":0,"added_torrent_ids":["x"]}')
    const done = openAddDialog({ urls: `${HASH}\nmagnet:?xt=urn:btih:${'b'.repeat(40)}` })
    await dialog()
    fireEvent.click(ok('添加 2 个'))
    await done
    expect(m.toast.info).toHaveBeenCalledWith('已添加 1 个种子，1 个未能添加（可能已存在）')
    expect(m.toast.success).not.toHaveBeenCalled()
    expect(m.syncNow).toHaveBeenCalled()
  })

  it('says when the server is still fetching the torrents (202)', async () => {
    setApiVersion('2.16.2')
    m.api.add.mockResolvedValueOnce('{"success_count":0,"failure_count":0,"pending_count":1,"added_torrent_ids":[]}')
    const done = openAddDialog({ urls: 'https://example.org/a.torrent' })
    await dialog()
    fireEvent.click(ok('添加'))
    await done
    expect(m.toast.info).toHaveBeenCalledWith('1 个种子正在获取中，完成后自动添加')
  })

  it('takes a bare 409 as "nothing added"', async () => {
    setApiVersion('2.16.2')
    m.api.add.mockRejectedValueOnce(new ApiError(409, 'HTTP 409'))
    void openAddDialog({ urls: HASH })
    const dlg = await dialog()
    fireEvent.click(ok('添加'))
    await within(dlg).findByText('没有添加任何种子：它们可能已在列表中，或链接无效。')
    expect(m.toast.success).not.toHaveBeenCalled()
    expect(m.toast.info).not.toHaveBeenCalled()
  })

  it("puts a category's download path back to the global setting (the server keeps what is left out since 2.16.2)", async () => {
    setApiVersion('2.16.2')
    m.state.categories = { tv: { name: 'tv', savePath: '/mnt/tv', download_path: '/tmp/tv' } }
    const done = openCategoryDialog('tv')
    const dlg = await dialog()
    // The select, not the path field beside it (both named after the download path).
    const dl = within(dlg).getAllByRole('combobox', { name: '下载路径' }).find((el) => el.tagName === 'SELECT') as HTMLSelectElement
    expect(dl.value).toBe('yes')
    fireEvent.change(dl, { target: { value: 'default' } })
    fireEvent.click(ok('保存'))
    await done
    // null = "back to the global setting" (the API module sends an empty downloadPathEnabled: tests/core/api-216.test.ts).
    expect(m.api.editCategory).toHaveBeenCalledWith('tv', '/mnt/tv', null)
  })

  it('removes at once, keeping the files, when confirm_torrent_deletion is off (5.3)', async () => {
    m.prefs = { ...m.prefs, confirm_torrent_deletion: false }
    await confirmDelete(['a'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(m.api.remove).toHaveBeenCalledWith(['a'], false)
  })

  it('edits a category that already follows the global download path through the API module', async () => {
    const done = openCategoryDialog('tv')
    await dialog()
    fireEvent.click(ok('保存'))
    await done
    expect(m.api.editCategory).toHaveBeenCalledWith('tv', '/mnt/tv', undefined)
    expect(m.post).not.toHaveBeenCalled()
  })
})
