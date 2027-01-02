import type { ReactElement } from 'react'

import { deleteUndoHint } from '@/components/compounds/delete-confirm-copy'
import { ReasonButton } from '@/components/compounds/reason-button'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

import { fullTokenLabel } from './chapter-copy'

export type ChapterRegenerateConfirmProps = {
  open: boolean
  chapterNumber: number
  /** lore-mgmt's model for the story; null when it resolves to none, and the body names none. */
  model: string | null
  /** The chapter's stored size, as its card shows it. */
  tokens: number
  /** Set while a run holds the gate; `Regenerate` disables with it. */
  blockedReason?: string
  onCancel: () => void
  onConfirm: () => void
}

/** chapter-timeline.md → Regenerate summary. */
export function ChapterRegenerateConfirm({
  open,
  chapterNumber,
  model,
  tokens,
  blockedReason,
  onCancel,
  onConfirm,
}: ChapterRegenerateConfirmProps): ReactElement {
  const range = { number: chapterNumber, tokens: fullTokenLabel(tokens) }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent busy={blockedReason != null}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('chapters:regenerateConfirm.title', { number: chapterNumber })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {model != null
              ? t('chapters:regenerateConfirm.framing', { ...range, model })
              : t('chapters:regenerateConfirm.framingNoModel', range)}
            <Text size="sm">
              {`\n\n${t('chapters:regenerateConfirm.worldUnchanged')} ${deleteUndoHint()}`}
            </Text>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          {/* Not AlertDialogAction: it would also request close, and the owner closes on the press. */}
          <ReasonButton
            layout="stretch"
            variant="primary"
            disabled={blockedReason != null}
            disabledReason={blockedReason}
            onPress={onConfirm}
          >
            <Text>{t('chapters:regenerateConfirm.confirm')}</Text>
          </ReasonButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
