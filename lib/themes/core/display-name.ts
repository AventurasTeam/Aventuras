import { t } from '@/lib/i18n'

import { themes } from './registry'

/** The name to show for a stored theme id: 'system' and an id the registry lacks read as System. */
export function themeDisplayName(themeId: string): string {
  const theme = themes.find((candidate) => candidate.id === themeId)
  if (theme === undefined) return t('settings:themes.system')
  return theme.nameKey === undefined ? theme.name : t(theme.nameKey)
}
