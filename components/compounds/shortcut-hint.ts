import { Platform } from 'react-native'

import { t } from '@/lib/i18n'

/**
 * A shortcut's hint for `key` on web: `⌘` and the key on Apple platforms, else the translated
 * Ctrl form (`Ctrl+S`). Null on native, where no shortcut is bound.
 */
export function shortcutHintFor(key: string): string | null {
  if (Platform.OS !== 'web') return null
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent ?? '') : ''
  return /Mac|iPhone|iPad|iPod/.test(ua) ? `⌘${key}` : t('shortcutHint.ctrl', { key })
}
