import { describe, expect, it } from 'vitest'
import { looksLikeHtml, renderDescription } from '~/pages/rss/sanitize'

const label = (alt: string) => (alt ? `[img: ${alt}]` : '[img]')
const html = (src: string, base?: string) => {
  const d = renderDescription(src, { base, imageLabel: label })
  if (d.kind !== 'html') throw new Error(`expected html, got ${d.kind}`)
  const box = document.createElement('div')
  box.innerHTML = d.html
  return { box, html: d.html }
}

describe('renderDescription', () => {
  it('tells plain text from HTML', () => {
    expect(looksLikeHtml('a < b and c > d')).toBe(false)
    expect(looksLikeHtml('<p>hi</p>')).toBe(true)
    expect(looksLikeHtml('line<br>break')).toBe(true)
    expect(renderDescription('', { imageLabel: label })).toEqual({ kind: 'empty' })
    expect(renderDescription('   ', { imageLabel: label })).toEqual({ kind: 'empty' })
  })

  it('keeps plain text with its line breaks, decoding entities', () => {
    expect(renderDescription('Line 1\nLine 2', { imageLabel: label })).toEqual({ kind: 'text', text: 'Line 1\nLine 2' })
    expect(renderDescription('Tom &amp; Jerry', { imageLabel: label })).toEqual({ kind: 'text', text: 'Tom & Jerry' })
  })

  it('drops scripts, styles, frames, forms, handlers and the app’s own hooks', () => {
    const { box, html: out } = html(
      '<p class="dlg" id="root" style="position:fixed" onclick="x()">Hi</p><script>alert(1)</script><style>*{}</style>' +
        '<iframe src="https://evil.example"></iframe><object data="x"></object><form action="/x"><input name="a"></form>' +
        '<a href="javascript:alert(1)">bad</a><svg><script>1</script></svg>',
    )
    expect(box.querySelector('script, style, iframe, object, form, input, svg')).toBeNull()
    expect(out).not.toMatch(/onclick|class=|id=|style=|javascript:/)
    expect(box.querySelector('p')!.textContent).toBe('Hi')
    expect(box.querySelector('a')!.hasAttribute('href')).toBe(false)
  })

  it('opens links in a new tab without opener or referrer, resolving relative ones against the article', () => {
    const { box } = html('<a href="/page">rel</a> <a href="https://b.example/x" target="_self">abs</a> <a href="magnet:?xt=urn:btih:1">m</a>', 'https://a.example/post/1')
    const links = [...box.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://a.example/page', 'https://b.example/x', 'magnet:?xt=urn:btih:1'])
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    }
  })

  it('leaves no link into the WebUI when there is no base to resolve against', () => {
    const { box } = html('<a href="/api/v2/app/shutdown">x</a>')
    expect(box.querySelector('a')!.hasAttribute('href')).toBe(false)
  })

  it('turns remote images into links, keeps inline ones, and labels images inside links', () => {
    const { box } = html(
      '<p><img src="https://cdn.example/poster.jpg" alt="Poster" onerror="x()" srcset="a 1x"></p>' +
        '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="dot" loading="lazy"></p>' +
        '<p><a href="https://a.example/"><img src="https://cdn.example/thumb.jpg"></a></p>' +
        '<p><img src="data:image/svg+xml;base64,PHN2Zz4="></p>',
    )
    const imgs = [...box.querySelectorAll('img')]
    expect(imgs).toHaveLength(1)
    expect(imgs[0]!.getAttribute('src')).toMatch(/^data:image\/png/)
    expect(imgs[0]!.hasAttribute('loading')).toBe(false)
    const asLink = box.querySelector('a.rs-img')!
    expect(asLink.getAttribute('href')).toBe('https://cdn.example/poster.jpg')
    expect(asLink.textContent).toBe('[img: Poster]')
    expect(asLink.getAttribute('rel')).toBe('noopener noreferrer')
    // No <a> inside an <a>: the thumbnail's link keeps a text label.
    const outer = [...box.querySelectorAll('a')].find((a) => a.getAttribute('href') === 'https://a.example/')!
    expect(outer.querySelector('a')).toBeNull()
    expect(outer.textContent).toBe('[img]')
    // An SVG data image is neither shown nor fetched.
    expect(box.textContent).toContain('[img]')
  })

  it('drops labels that would click the app, popovers, colours and non-web links', () => {
    const { box, html: out } = html(
      '<label for="save">Click</label><div popover="manual">p</div><p><font color="#000">dark</font></p>' +
        '<table bgcolor="white"><tbody><tr><td>t</td></tr></tbody></table>' +
        '<a href="data:text/html,hi">d</a><a href="vbscript:x">v</a><a href="//evil.example/x">p</a>',
    )
    expect(out).not.toMatch(/\bfor=|popover|color=|bgcolor=|data:|vbscript:/)
    expect(box.querySelector('label')!.textContent).toBe('Click')
    expect([...box.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([null, null, null])
  })

  it('resolves protocol-relative links against the article, and drops links that cannot be resolved', () => {
    const { box } = html('<a href="//b.example/x">p</a><a href="#top">t</a>', 'https://a.example/post')
    expect([...box.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['https://b.example/x', 'https://a.example/post#top'])
    const { box: none } = html('<a href="page">x</a>', 'magnet:?xt=urn:btih:1')
    expect(none.querySelector('a')!.hasAttribute('href')).toBe(false)
  })
})
