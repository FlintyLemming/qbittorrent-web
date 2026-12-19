import createDOMPurify, { type Config, type DOMPurify } from 'dompurify'
import { safeUrl } from './model'

/**
 * An article's description is whatever the feed's author wrote. It may not run code, restyle or impersonate the app
 * (styles, colours, classes, ids, forms, labels), take focus, speak for the app to screen readers, or load anything:
 * qBittorrent's CSP blocks remote images anyway, so each becomes a link to it. Links open in a new tab without an
 * opener or referrer.
 */
const CONFIG: Config & { RETURN_DOM: true } = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select',
    'option', 'textarea', 'link', 'meta', 'base', 'video', 'audio', 'source', 'track', 'picture', 'map', 'area',
    'noscript', 'template', 'dialog', 'portal',
  ],
  FORBID_ATTR: [
    'style', 'class', 'id', 'name', 'tabindex', 'autofocus', 'accesskey', 'contenteditable', 'role', 'background',
    'srcset', 'sizes', 'usemap', 'ping', 'target', 'download', 'form', 'formaction', 'loading',
    // A <label for> would click the app's own controls; popovers draw over the page; colours of a light page would be
    // unreadable in the dark theme.
    'for', 'popover', 'popovertarget', 'popovertargetaction', 'color', 'bgcolor',
  ],
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false,
  // DOMPurify's default list without the messaging schemes, plus magnet: (the reader hands those to the add dialog).
  // Relative URLs pass here and are resolved (or dropped) by hardenLinks / replaceImages.
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|magnet):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  RETURN_DOM: true,
}

/** Images the page may show: inline data, which needs no request (CSP allows `data:` images). */
const INLINE_IMAGE = /^data:image\/(png|gif|jpe?g|webp|bmp|avif);/i

let purifier: DOMPurify | null = null
/** An instance of our own: hooks or settings another part adds to the shared one do not reach us, nor ours them. */
const purify = (): DOMPurify => (purifier ??= createDOMPurify(window))

export type Description = { kind: 'html'; html: string } | { kind: 'text'; text: string } | { kind: 'empty' }

/** Tags, not just a stray "<" or "a < b" in plain text. */
const TAG = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/i
const ENTITY = /&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i

export const looksLikeHtml = (s: string): boolean => TAG.test(s)

/** Plain text that came entity-escaped ("Tom &amp; Jerry"): decoded by an inert parser, which runs and loads nothing. */
function decodeEntities(s: string): string {
  if (!ENTITY.test(s)) return s
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${s}`, 'text/html')
  return doc.body.textContent ?? s
}

function hardenLinks(root: Element, base: string | undefined): void {
  for (const a of root.querySelectorAll('a')) {
    const href = a.getAttribute('href')
    const url = href === null ? null : safeUrl(href, base)
    if (url) {
      a.setAttribute('href', url)
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    } else a.removeAttribute('href')
  }
}

function replaceImages(root: Element, base: string | undefined, imageLabel: (alt: string) => string): void {
  const doc = root.ownerDocument
  for (const img of [...root.querySelectorAll('img')]) {
    const src = img.getAttribute('src')?.trim() ?? ''
    if (INLINE_IMAGE.test(src)) {
      for (const attr of [...img.attributes]) if (!['src', 'alt', 'title', 'width', 'height'].includes(attr.name)) img.removeAttribute(attr.name)
      continue
    }
    const label = imageLabel((img.getAttribute('alt') ?? img.getAttribute('title') ?? '').trim())
    const url = safeUrl(src, base)
    // Inside a link the label alone: an <a> in an <a> would be split apart when the HTML is parsed again.
    if (!url || img.closest('a')) {
      img.replaceWith(doc.createTextNode(label))
      continue
    }
    const a = doc.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.className = 'rs-img'
    a.textContent = label
    img.replaceWith(a)
  }
}

/**
 * The description as safe HTML, or as text when it holds no tags (its line breaks are kept by the reader's
 * `white-space: pre-wrap`). `base` (the article's link) resolves relative links and images, so none points into the
 * WebUI itself. `imageLabel` names an image that is shown as a link.
 */
export function renderDescription(desc: string | undefined, o: { base?: string; imageLabel: (alt: string) => string }): Description {
  const src = (desc ?? '').trim()
  if (!src) return { kind: 'empty' }
  if (!looksLikeHtml(src)) return { kind: 'text', text: decodeEntities(src) }
  const body = purify().sanitize(src, CONFIG)
  if (!body) return { kind: 'text', text: src }
  const base = o.base ? (safeUrl(o.base) ?? undefined) : undefined
  replaceImages(body, base, o.imageLabel)
  hardenLinks(body, base)
  const html = body.innerHTML.trim()
  return html ? { kind: 'html', html } : { kind: 'empty' }
}
