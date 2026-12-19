/**
 * Adding torrents by dropping files on the page or pasting links into it (outside text fields): what counts as a
 * torrent link or file. The DOM wiring is in DropPaste.tsx.
 */

const MAGNET = /^magnet:\?\S+/i
const URL_LINK = /^https?:\/\/\S+/i
const BC_LINK = /^bc:\/\/bt\/\S+/i
/** A bare info-hash: v1 (40 hex or 32 base32) or v2 (64 hex). */
const INFO_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64}|[a-z2-7]{32})$/i

/** The links in pasted or dropped text, one per whitespace-separated token, de-duplicated, in order. */
export function extractLinks(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/\s+/)) {
    // Text copied from a page or chat often wraps a link in brackets or quotes.
    const tok = raw.replace(/^[<("'“‘[]+|[>)"'”’\],;。，]+$/g, '')
    if (!tok || seen.has(tok)) continue
    if (MAGNET.test(tok) || URL_LINK.test(tok) || BC_LINK.test(tok) || INFO_HASH.test(tok)) {
      seen.add(tok)
      out.push(tok)
    }
  }
  return out
}

/** A .torrent file, by extension or by type (some systems send one without the other). */
export const isTorrentFile = (f: Pick<File, 'name' | 'type'>): boolean =>
  /\.torrent$/i.test(f.name) || f.type === 'application/x-bittorrent'

export function torrentFiles<F extends Pick<File, 'name' | 'type'>>(files: ArrayLike<F> | null | undefined): F[] {
  return files ? Array.from(files).filter(isTorrentFile) : []
}

/** A drag that may carry something to add: files, or a link dragged from another page. */
export const dragMayAdd = (types: readonly string[] | null | undefined): boolean =>
  !!types && (types.includes('Files') || types.includes('text/uri-list'))
