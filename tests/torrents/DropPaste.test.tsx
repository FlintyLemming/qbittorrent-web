import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropPaste } from '~/pages/torrents/DropPaste'
import { toast } from '~/ui/Toast'

vi.mock('~/ui/Toast', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }))

const file = (name: string, type = '') => new File(['x'], name, { type })
const transfer = (o: { types: string[]; files?: File[]; text?: string }) => ({
  types: o.types,
  files: o.files ?? [],
  dropEffect: 'none',
  getData: (type: string) => (type === 'text/plain' ? (o.text ?? '') : ''),
})
const hint = () => document.querySelector('.tp-drop')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('DropPaste', () => {
  it('shows the hint while files are dragged over, and adds the .torrent files dropped', () => {
    const onFiles = vi.fn()
    render(() => <DropPaste onFiles={onFiles} onLinks={vi.fn()} />)
    fireEvent.dragEnter(window, { dataTransfer: transfer({ types: ['Files'] }) })
    expect(hint()).toBeTruthy()
    const a = file('a.torrent')
    fireEvent.drop(window, { dataTransfer: transfer({ types: ['Files'], files: [a, file('notes.txt')] }) })
    expect(hint()).toBeNull()
    expect(onFiles).toHaveBeenCalledWith([a])
  })

  it('drops the hint when the drag goes quiet without a dragleave', () => {
    vi.useFakeTimers()
    render(() => <DropPaste onFiles={vi.fn()} onLinks={vi.fn()} />)
    fireEvent.dragEnter(window, { dataTransfer: transfer({ types: ['Files'] }) })
    fireEvent.dragOver(window, { dataTransfer: transfer({ types: ['Files'] }) })
    vi.advanceTimersByTime(500)
    expect(hint()).toBeTruthy()
    vi.advanceTimersByTime(1000)
    expect(hint()).toBeNull()
  })

  it('says so when none of the dropped files is a torrent', () => {
    const onFiles = vi.fn()
    render(() => <DropPaste onFiles={onFiles} onLinks={vi.fn()} />)
    fireEvent.drop(window, { dataTransfer: transfer({ types: ['Files'], files: [file('photo.jpg', 'image/jpeg')] }) })
    expect(onFiles).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledWith('拖入的文件中没有 .torrent 文件')
  })

  it('takes pasted links outside text fields only', () => {
    const onLinks = vi.fn()
    render(() => (
      <>
        <DropPaste onFiles={vi.fn()} onLinks={onLinks} />
        <input data-testid="field" />
      </>
    ))
    const clip = { getData: () => 'see magnet:?xt=urn:btih:abc and https://example.org/a.torrent', files: [] }
    fireEvent.paste(document.querySelector('[data-testid="field"]')!, { clipboardData: clip })
    expect(onLinks).not.toHaveBeenCalled()
    fireEvent.paste(document.body, { clipboardData: clip })
    expect(onLinks).toHaveBeenCalledWith('magnet:?xt=urn:btih:abc\nhttps://example.org/a.torrent')
  })
})
