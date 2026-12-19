import type { FieldDef, Section } from '../model'

/** Byte rates in the API, edited in KiB/s as qBittorrent's own WebUI does; 0 = unlimited. */
const rate = (id: string): FieldDef => ({ id, kind: 'number', unit: 'kibs', factor: 1024, min: 0 })

/** 0 every day, 1 weekdays, 2 weekends, 3–9 Monday to Sunday. */
const DAYS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((v) => ({ value: v, label: `o.days.${v}` }))

/** 速度: global and alternative limits, the alternative limits' schedule, what the limits apply to. */
export const speed: readonly Section[] = [
  {
    id: 'global',
    note: true,
    fields: [rate('up_limit'), rate('dl_limit')],
  },
  {
    id: 'alt',
    note: true,
    fields: [
      { ...rate('alt_up_limit'), label: 'f.up_limit' },
      { ...rate('alt_dl_limit'), label: 'f.dl_limit' },
      { id: 'scheduler_enabled', kind: 'switch' },
      {
        id: 'schedule_from',
        kind: 'time',
        keys: ['schedule_from_hour', 'schedule_from_min'],
        dependsOn: 'scheduler_enabled',
      },
      { id: 'schedule_to', kind: 'time', keys: ['schedule_to_hour', 'schedule_to_min'], dependsOn: 'scheduler_enabled' },
      { id: 'scheduler_days', kind: 'select', options: DAYS, dependsOn: 'scheduler_enabled' },
    ],
    checks: [
      {
        // qBittorrent refuses a schedule that starts when it ends.
        ids: ['schedule_from', 'schedule_to', 'scheduler_enabled'],
        target: 'schedule_to',
        test: (get) => {
          const from = get('schedule_from')?.text
          return from !== undefined && from === get('schedule_to')?.text ? { key: 'err.same_time' } : null
        },
      },
    ],
  },
  {
    id: 'rate',
    fields: [
      { id: 'limit_utp_rate', kind: 'switch' },
      { id: 'limit_tcp_overhead', kind: 'switch' },
      { id: 'limit_lan_peers', kind: 'switch' },
    ],
  },
]
