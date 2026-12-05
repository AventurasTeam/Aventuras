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
  /** The stories that use the model; read before the dialog opens. */
  users: LocalModelUser[]
  isAppDefault: boolean
  /** A refusal or failure carries its line, already formatted. */
  status: { phase: 'idle' | 'pending' } | { phase: 'refused' | 'failed'; message: string }
  onConfirm: () => void
}

/** model-management.md → Removal: the confirm, or the warn-and-confirm naming the stories. */
export function RemoveLocalModelDialog({
  open,
  onOpenChange,
  modelLabel,
  users,
  isAppDefault,
  status,
  onConfirm,
}: RemoveLocalModelDialogProps): ReactElement {
  const pending = status.phase === 'pending'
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
            {users.length > 0 ? (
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
        {status.phase === 'refused' ? (
          <View role="status">
            <Text size="sm" variant="secondary">
              {status.message}
            </Text>
          </View>
        ) : status.phase === 'failed' ? (
          <View role="alert" accessibilityLiveRegion="assertive">
            <Text size="sm" className="text-danger">
              {status.message}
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
          <Button variant="destructive" loading={pending} onPress={onConfirm}>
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
            onPress: () => void openDialog(),
          },
        ]}
      />
      <RemoveLocalModelDialog {...dialogProps} />
    </>
  )
}
