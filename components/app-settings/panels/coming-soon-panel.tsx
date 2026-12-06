import { type ReactElement } from 'react'

import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'

export function ComingSoonPanel(): ReactElement {
  return <EmptyState title={t('settings:comingSoon')} />
}
