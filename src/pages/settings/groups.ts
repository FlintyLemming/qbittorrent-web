import { advanced } from './fields/advanced'
import { behavior } from './fields/behavior'
import { bittorrent } from './fields/bittorrent'
import { connection } from './fields/connection'
import { downloads } from './fields/downloads'
import { rss } from './fields/rss'
import { speed } from './fields/speed'
import { webui } from './fields/webui'
import type { Check, FieldDef, Section } from './model'

/** The pages of the settings, in the order of qBittorrent's options dialog. */
export const GROUP_IDS = ['behavior', 'downloads', 'connection', 'speed', 'bittorrent', 'rss', 'webui', 'advanced'] as const
export type GroupId = (typeof GROUP_IDS)[number]

export const DEFAULT_GROUP: GroupId = 'downloads'

export const SECTIONS: Record<GroupId, readonly Section[]> = {
  behavior,
  downloads,
  connection,
  speed,
  bittorrent,
  rss,
  webui,
  advanced,
}

export const isGroup = (s: string): s is GroupId => (GROUP_IDS as readonly string[]).includes(s)

/** "#/settings/<sub>": the group it names, or null for '' and unknown names. */
export const groupOf = (sub: string): GroupId | null => {
  const head = sub.split('/')[0] ?? ''
  return isGroup(head) ? head : null
}

export const ALL_FIELDS: readonly FieldDef[] = GROUP_IDS.flatMap((g) => SECTIONS[g].flatMap((s) => s.fields))
export const ALL_CHECKS: readonly Check[] = GROUP_IDS.flatMap((g) => SECTIONS[g].flatMap((s) => s.checks ?? []))

const BY_ID = new Map(ALL_FIELDS.map((f) => [f.id, f]))
export const fieldById = (id: string): FieldDef | undefined => BY_ID.get(id)

/** Fields drawn on another field's row (file_log_age_type beside file_log_age), not listed on their own. */
export const COMPANIONS: ReadonlySet<string> = new Set(ALL_FIELDS.flatMap((f) => (f.companion ? [f.companion] : [])))

const GROUP_OF_FIELD =new Map<string, GroupId>(GROUP_IDS.flatMap((g) => SECTIONS[g].flatMap((s) => s.fields.map((f) => [f.id, g] as const))))

export const groupOfField = (id: string): GroupId | undefined => GROUP_OF_FIELD.get(id)

/** The groups holding one of these fields (the side nav marks them). */
export function groupsOf(ids: Iterable<string>): Set<GroupId> {
  const out = new Set<GroupId>()
  for (const id of ids) {
    const g = GROUP_OF_FIELD.get(id)
    if (g) out.add(g)
  }
  return out
}
