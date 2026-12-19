import { t } from '~/i18n'
import type { DurationLabels } from './format'

/** The duration unit suffixes in the current language, for formatDuration / formatEta. */
export const durationLabels = (): DurationLabels => ({ d: t('unit.d'), h: t('unit.h'), m: t('unit.m'), s: t('unit.s') })
