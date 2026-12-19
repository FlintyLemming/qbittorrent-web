import { createMemo, Match, Show, Switch } from 'solid-js'
import { t } from '~/i18n'
import { Button } from '~/ui/Button'
import { Icon } from '~/ui/Icon'
import { articleDate } from './ArticleList'
import { downloadUrl, isMagnet, pageUrl, type ArticleRow } from './model'
import { renderDescription, type Description } from './sanitize'

const EMPTY: Description = { kind: 'empty' }

/**
 * The open article: title, date, author, feed, 下载 / 打开链接, and its description, sanitized (see sanitize.ts). A
 * magnet link in the text goes to the add dialog rather than to whatever the browser would do with it.
 */
export function ArticleReader(props: { row: ArticleRow | null; onDownload: (url: string) => void; showActions: boolean }) {
  const desc = createMemo(() => {
    const r = props.row
    if (!r) return EMPTY
    return renderDescription(r.article.description, {
      base: r.article.link,
      imageLabel: (alt) => (alt ? t('rss.image_alt', { alt }) : t('rss.image')),
    })
  })

  const html = () => {
    const d = desc()
    return d.kind === 'html' ? d.html : null
  }
  const text = () => {
    const d = desc()
    return d.kind === 'text' ? d.text : null
  }

  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href]')
    const href = a?.getAttribute('href')
    if (!href || !isMagnet(href)) return
    e.preventDefault()
    props.onDownload(href)
  }

  return (
    <Show
      when={props.row}
      fallback={
        <div class="empty rs-reader-empty">
          <span class="empty-art">
            <Icon name="rss" size={40} />
          </span>
          <div class="empty-hint">{t('rss.pick_article')}</div>
        </div>
      }
    >
      {(row) => {
        const a = () => row().article
        const dl = () => downloadUrl(a())
        const link = () => pageUrl(a())
        return (
          <article class="rs-read" aria-label={a().title || t('rss.untitled')}>
            <header class="rs-read-head">
              <h2 class="rs-read-title">
                <Show when={link()} fallback={a().title || t('rss.untitled')}>
                  {(href) => (
                    <a href={href()} target="_blank" rel="noopener noreferrer">
                      {a().title || t('rss.untitled')}
                    </a>
                  )}
                </Show>
              </h2>
              <div class="rs-read-meta">
                <span class="rs-read-feed">{row().feedName}</span>
                <Show when={articleDate(row())}>
                  <span>{articleDate(row())}</span>
                </Show>
                <Show when={a().author}>
                  <span>{a().author}</span>
                </Show>
              </div>
              <Show when={props.showActions}>
                <div class="rs-read-acts">
                  <Button variant="primary" icon="download" disabled={!dl()} onClick={() => dl() && props.onDownload(dl()!)}>
                    {t('rss.download')}
                  </Button>
                  <Show when={link()}>
                    {(href) => (
                      <a class="btn" href={href()} target="_blank" rel="noopener noreferrer">
                        <Icon name="external" size={14} />
                        {t('rss.open_link')}
                      </a>
                    )}
                  </Show>
                </div>
              </Show>
            </header>
            <Switch>
              <Match when={html()}>{(h) => <div class="md rs-desc" innerHTML={h()} onClick={onClick} />}</Match>
              <Match when={text()}>{(tx) => <div class="rs-desc rs-desc-text">{tx()}</div>}</Match>
              <Match when={true}>
                <div class="rs-desc rs-desc-none">{t('rss.no_description')}</div>
              </Match>
            </Switch>
          </article>
        )
      }}
    </Show>
  )
}
