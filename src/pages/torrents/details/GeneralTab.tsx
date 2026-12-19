import { createMemo, For, Index, Show, untrack } from 'solid-js'
import * as api from '~/api'
import type { PieceState, TorrentProperties } from '~/api/types'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'
import { formatPercent } from '~/lib/format'
import { isChecking } from '~/lib/torrent'
import { durationLabels } from '~/lib/units'
import { sync } from '~/state/sync'
import { Button } from '~/ui/Button'
import { InfoBar, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { infoRows, linkify, showsAvailability, transferRows, type InfoRow } from './general'
import { availabilityText, pieceCounts } from './pieces'
import { AvailabilityBar, PiecesBar } from './PiecesBar'
import { createPolled } from './poller'
import { pieceAvailability } from './requests'
import type { TabProps } from './slot'
import { copyAndTell, isAbort, pollable } from './util'

interface GeneralData {
  /** `availability` (distributed copies of the wanted files): Web API 2.15.1+. */
  props: TorrentProperties & { availability?: number }
  pieces: PieceState[]
  /** Every piece was in at the last look: while the torrent stays complete the states need not be fetched again. */
  piecesDone: boolean
  /** How many peers have each piece (Web API 2.15.1+), while the torrent downloads. */
  avail?: number[]
}

/** torrents/pieceAvailability came with Web API 2.15.1 (qBittorrent 5.2). */
const hasPieceAvailability = (): boolean => apiAtLeast('2.15.1')

function Value(props: { row: InfoRow }) {
  return (
    <Show when={props.row.links} fallback={props.row.value}>
      <For each={linkify(props.row.value)}>
        {(seg) =>
          seg.href ? (
            <a href={seg.href} target="_blank" rel="noopener noreferrer">
              {seg.text}
            </a>
          ) : (
            seg.text
          )
        }
      </For>
    </Show>
  )
}

/** A block of label / value pairs: several pairs a line on a wide panel, one on a phone. */
function Pairs(props: { title: string; rows: InfoRow[]; busy?: boolean }) {
  return (
    <section class="td-sec">
      <h3 class="td-sh">
        <span>{props.title}</span>
        <Show when={props.busy}>
          <Spinner />
        </Show>
      </h3>
      <dl class="td-grid">
        <Index each={props.rows}>
          {(row) => (
            <div class="td-kv" classList={{ wide: !!row().wide }}>
              <dt>{t(row().label)}</dt>
              <dd classList={{ mono: !!row().mono }}>
                <span class="td-val">
                  <Value row={row()} />
                </span>
                <Show when={row().copy}>
                  <button
                    type="button"
                    class="td-copy"
                    title={t('common.copy')}
                    aria-label={t('details.copy_value', { label: t(row().label) })}
                    onClick={() => void copyAndTell(row().value)}
                  >
                    <Icon name="copy" size={12} />
                  </button>
                </Show>
              </dd>
            </div>
          )}
        </Index>
      </dl>
    </section>
  )
}

/** 常规: the pieces bar, then 传输 (live figures) and 信息 (what the torrent is). */
export function GeneralTab(props: TabProps) {
  const torrent = () => sync.torrents[props.hash]
  const polled = createPolled<GeneralData>({
    hash: () => props.hash,
    cache: 'general',
    allowed: pollable(() => props.hash),
    async load(hash, signal, prev) {
      const tor = untrack(() => sync.torrents[hash])
      const reuse = !!prev?.piecesDone && !!tor && tor.progress >= 1 && !isChecking(tor.state)
      const wantAvail = hasPieceAvailability() && showsAvailability(tor)
      const [p, pieces, avail] = await Promise.all([
        api.torrents.properties(hash, signal),
        reuse ? Promise.resolve(prev.pieces) : api.torrents.pieceStates(hash, signal),
        // The bar is extra: a failure leaves it out rather than the whole tab.
        wantAvail
          ? pieceAvailability(hash, signal).catch((e: unknown) => {
              if (isAbort(e)) throw e
              return undefined
            })
          : undefined,
      ])
      return {
        props: p,
        pieces,
        piecesDone: pieces.length > 0 && pieces.every((s) => s === 2),
        avail: Array.isArray(avail) ? avail : undefined,
      }
    },
  })

  const src = () => ({ props: polled.data()?.props, torrent: torrent() })
  const transfer = createMemo(() => transferRows(src(), durationLabels()))
  const info = createMemo(() => infoRows(src()))
  const pieces = () => polled.data()?.pieces
  const barLabel = createMemo(() => {
    const s = pieces()
    if (!s?.length) return t('details.g.no_pieces')
    const [, busy, have] = pieceCounts(s)
    return t('details.g.pieces_bar', { have, busy, n: s.length })
  })
  const avail = () => polled.data()?.avail
  const availShown = () => hasPieceAvailability() && showsAvailability(torrent()) && !!avail()?.length
  const availAvg = () => availabilityText(polled.data()?.props.availability ?? torrent()?.availability)
  const availLabel = () => (availAvg() ? t('details.g.avail_bar', { avg: availAvg() }) : t('details.g.availability'))

  return (
    <div class="td-scroll td-gen">
      <Show when={polled.error()}>
        {(msg) => (
          <InfoBar role="alert" actions={<Button onClick={() => void polled.refresh()}>{t('common.retry')}</Button>}>
            {t('details.load_failed', { msg: msg() })}
          </InfoBar>
        )}
      </Show>
      <div class="td-prog">
        <span class="td-prog-l">{t('details.g.progress')}</span>
        <PiecesBar states={pieces()} label={barLabel()} />
        <span class="td-prog-v">{formatPercent(torrent()?.progress ?? 0)}</span>
      </div>
      <div class="td-legend" aria-hidden="true">
        <span>
          <i class="have" />
          {t('details.g.legend_have')}
        </span>
        <span>
          <i class="busy" />
          {t('details.g.legend_busy')}
        </span>
        <span>
          <i />
          {t('details.g.legend_missing')}
        </span>
      </div>
      <Show when={availShown()}>
        <div class="td-prog td-avail">
          <span class="td-prog-l">{t('details.g.availability')}</span>
          <AvailabilityBar values={avail()} label={availLabel()} />
          <span class="td-prog-v">{availAvg()}</span>
        </div>
      </Show>
      <Pairs title={t('details.g.transfer')} rows={transfer()} busy={polled.loading()} />
      <Pairs title={t('details.g.info')} rows={info()} />
    </div>
  )
}
