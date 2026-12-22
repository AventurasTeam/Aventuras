import { t } from './i18n'

function scaled(value: number): string {
  return value < 9.95 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value))
}

/**
 * Decimal units (1 KB = 1,000 bytes) from KB up: a non-empty file under 1 KB reads as 1 KB, and
 * MB and GB show one decimal below 10.
 */
export function byteSizeLabel(bytes: number): string {
  if (bytes < 999_500) {
    const kb = bytes > 0 ? Math.max(1, Math.round(bytes / 1_000)) : 0
    return t('byteSize.kb', { value: kb })
  }
  if (bytes < 999_500_000) return t('byteSize.mb', { value: scaled(bytes / 1_000_000) })
  return t('byteSize.gb', { value: scaled(bytes / 1_000_000_000) })
}
