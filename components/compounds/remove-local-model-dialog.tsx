import type { ReactElement } from 'react'
import { View } from 'react-native'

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
import type { InstalledModelInfo } from '@/lib/embedder'
import type { LocalModelUser, RemoveLocalModelResult } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'

import { OverflowMenu } from './overflow-menu'
import { formatUsersList } from './remove-local-model-copy'
import { useRemoveLocalModel } from './use-remove-local-model'

export type RemoveLocalModelDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  modelLabel: string
  /** null while the users are read. */
  users: LocalModelUser[] | null
  isAppDefault: boolean
  phase: 'idle' | 'pending' | 'refused' | 'failed'
  /** The refusal or failure line, already formatted. */
  message: string | null
  onConfirm: () => void
}

/** model-management.md → Removal: the confirm, or the warn-and-confirm naming the stories. */
export function RemoveLocalModelDialog({
  open,
  onOpenChange,
  modelLabel,
  users,
  isAppDefault,
  phase,
  message,
  onConfirm,
}: RemoveLocalModelDialogProps): ReactElement {
  const pending = phase === 'pending'
  function handleOpenChange(next: boolean) {
    // Escape and Android back land here too; a delete can't stop partway.
    if (!next && pending) return
    onOpenChange(next)
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent busy={pending}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('settings:embedding.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <Text size="sm">
              {t('settings:embedding.remove.confirmBody', { model: modelLabel })}
            </Text>
            {users != null && users.length > 0 ? (
              <Text size="sm">{`\n\n${t('settings:embedding.remove.usedBody', {
                count: users.length,
                titles: formatUsersList(users),
              })}`}</Text>
            ) : null}
            {isAppDefault ? (
              <Text size="sm">{`\n\n${t('settings:embedding.remove.defaultLine')}`}</Text>
            ) : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {phase === 'refused' && message != null ? (
          <View role="status">
            <Text size="sm" variant="secondary">
              {message}
            </Text>
          </View>
        ) : phase === 'failed' && message != null ? (
          <View role="alert" accessibilityLiveRegion="assertive">
            <Text size="sm" className="text-danger">
              {message}
            </Text>
          </View>
        ) : null}
        <AlertDialogFooter>
          {/* AlertDialogCancel: Radix focuses an AlertDialog through its Cancel as it opens. */}
          <AlertDialogCancel asChild>
            <Button variant="secondary" disabled={pending}>
              <Text>{t('settings:embedding.remove.cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          {/* Plain button: AlertDialogAction also requests close, before the remove settles. */}
          <Button
            variant="destructive"
            disabled={users === null}
            loading={pending}
            onPress={onConfirm}
          >
            <Text>{t('settings:embedding.remove.confirm')}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A row's `⋯` handle with its `Remove…`; the dialog sits beside the menu so it outlives it. */
export function RemoveLocalModelRowMenu({
  model,
  remove,
  listUsers,
}: {
  model: InstalledModelInfo
  remove?: (modelId: string) => Promise<RemoveLocalModelResult>
  listUsers?: (modelId: string) => Promise<LocalModelUser[]>
}): ReactElement {
  const { dialogProps, openDialog } = useRemoveLocalModel(model, remove, listUsers)
  return (
    <>
      <OverflowMenu
        label={t('settings:embedding.rowMenuA11y', { model: dialogProps.modelLabel })}
        entries={[
          {
            key: 'remove',
            label: t('settings:embedding.remove.menuItem'),
            destructive: true,
            opensSheet: true,
            onPress: openDialog,
          },
        ]}
      />
      <RemoveLocalModelDialog {...dialogProps} />
    </>
  )
}
