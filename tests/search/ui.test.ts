import { describe, expect, it, vi } from 'vitest'

describe('remembered choices', () => {
  it('moves sorts and column widths kept under the old keys to search.<view>.<prop>', async () => {
    localStorage.clear()
    localStorage.setItem('qbw.search.widths', JSON.stringify({ name: 300 }))
    localStorage.setItem('qbw.search.sort', JSON.stringify({ col: 'size', desc: false }))
    localStorage.setItem('qbw.search.pluginWidths', JSON.stringify({ url: 200 }))
    localStorage.setItem('qbw.search.pluginSort', JSON.stringify({ col: 'version', desc: true }))
    vi.resetModules() // a fresh module, as after an update
    const ui = await import('~/pages/search/ui')
    expect(ui.resultWidths()).toEqual({ name: 300 })
    expect(ui.resultSort()).toEqual({ col: 'size', desc: false })
    expect(ui.pluginWidths()).toEqual({ url: 200 })
    expect(ui.pluginSort()).toEqual({ col: 'version', desc: true })
    for (const old of ['widths', 'sort', 'pluginWidths', 'pluginSort']) expect(localStorage.getItem(`qbw.search.${old}`)).toBeNull()
    expect(JSON.parse(localStorage.getItem('qbw.search.results.widths') ?? 'null')).toEqual({ name: 300 })
    expect(JSON.parse(localStorage.getItem('qbw.search.plugins.sort') ?? 'null')).toEqual({ col: 'version', desc: true })
  })
})
