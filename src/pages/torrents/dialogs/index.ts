/**
 * Helpers of the actions part that other parts of the torrents page may use. The dialogs themselves are opened through
 * src/pages/torrents/actions.ts. (Path fields, path helpers, error wording and tag names are shared: ~/ui/PathInput,
 * ~/lib/paths, ~/lib/errors, ~/lib/torrent.)
 */
export { LimitInput, UnitInput } from './parts'
export { hasMetadata, isComplete, selectionFlags, type SelectionFlags } from './selection'
export { bytesToKiB, kibToBytes, kibText, parseKiBField, commonValue } from './limits'
export { extractLinks, linkInfo, linkKind, parseMagnet, splitLinks, type LinkInfo, type LinkKind } from './links'
export { isTorrentFile } from './torrentFile'
export { validCategoryName } from './names'
