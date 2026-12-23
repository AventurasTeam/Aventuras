import type { ReactElement } from 'react'

import { Tag } from '@/components/ui/tag'
import { t } from '@/lib/i18n'

import { shortActionId } from './format'

type TurnTagProps = { actionId: string; onClear: () => void }

/** The Turn tag in a filter row; its × keeps Tag's own label and clears the tag alone. */
export function TurnTag({ actionId, onClear }: TurnTagProps): ReactElement {
  return (
    <Tag tone="accent" removable onRemove={onClear}>
      {t('diagnostics:parts.turnTag.label', { id: shortActionId(actionId) })}
    </Tag>
  )
}
