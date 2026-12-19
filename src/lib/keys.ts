/** Keyboard helpers every list and menu shares. */

/**
 * The letter of a Ctrl/⌘ shortcut: the one typed, or the physical key's on a layout without Latin letters (Russian,
 * Greek…), where Ctrl+A types "ф". A Latin layout keeps its own letters (AZERTY's A is the physical Q).
 */
export const shortcutLetter = (e: { key: string; code?: string }): string =>
  /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code ?? '') ? e.code!.slice(3).toLowerCase() : ''

/** The browser's platform name (User-Agent Client Hints first). */
export function currentPlatform(): string {
  if (typeof navigator === 'undefined') return ''
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return nav.userAgentData?.platform || nav.platform || ''
}

/** A Ctrl/⌘ shortcut as the platform writes it in a menu: "⌘C" on Apple systems, "Ctrl+C" elsewhere. */
export function modShortcut(letter: string, platform: string = currentPlatform()): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? `⌘${letter}` : `Ctrl+${letter}`
}
