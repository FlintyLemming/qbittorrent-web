/**
 * A pretend disk for app/getDirectoryContent (path completion in the add and location dialogs): fixed folders plus
 * every save path, category folder and torrent content the mock knows about, so what the UI suggests is consistent.
 */

export const normalizePath = (p: string): string => {
  const s = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  return s.length > 1 ? s.replace(/\/+$/, '') : s
}

export const isAbsolute = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)

/** Paths the mock can never write to. */
export const isReadOnly = (p: string): boolean => /^\/(proc|sys|dev|boot|usr|etc|bin|sbin|lib)(\/|$)/.test(normalizePath(p))

export class FakeFs {
  private readonly dirs = new Set<string>(['/'])
  private readonly files = new Set<string>()

  addDir(path: string): void {
    let p = normalizePath(path)
    if (!p.startsWith('/')) return
    while (p && !this.dirs.has(p)) {
      this.dirs.add(p)
      p = p.slice(0, p.lastIndexOf('/')) || '/'
    }
  }

  addFile(path: string): void {
    const p = normalizePath(path)
    if (!p.startsWith('/')) return
    this.files.add(p)
    this.addDir(p.slice(0, p.lastIndexOf('/')) || '/')
  }

  isDir(path: string): boolean {
    return this.dirs.has(normalizePath(path))
  }

  /** The full paths of a folder's entries, folders first, by name. */
  list(dir: string, mode: 'all' | 'dirs' | 'files'): string[] {
    const base = normalizePath(dir)
    const prefix = base === '/' ? '/' : base + '/'
    const child = (p: string) => p !== base && p.startsWith(prefix) && !p.slice(prefix.length).includes('/')
    const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    const dirs = mode === 'files' ? [] : [...this.dirs].filter(child).sort(byName)
    const files = mode === 'dirs' ? [] : [...this.files].filter(child).sort(byName)
    return [...dirs, ...files]
  }
}
