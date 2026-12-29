import type { ReactElement } from 'react'

import { TextLink } from '@/components/compounds/text-link'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

/** An entry's label: a link back to it in the reader, or plain text where `open` is null. */
export function EntryRef({
  label,
  open,
  plainTone = 'muted',
}: {
  label: string
  open: (() => void) | null
  /** The plain text's; a link keeps its own. */
  plainTone?: 'muted' | 'secondary'
}): ReactElement {
  if (open === null) {
    return (
      <Text size="sm" variant={plainTone}>
        {`${label}${LABEL_SLACK}`}
      </Text>
    )
  }
  return <TextLink label={t('diagnostics:deltas.entryLink', { entry: label })} onPress={open} />
}
