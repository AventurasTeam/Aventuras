import { useCallback, useRef, useState } from 'react'

import { logger } from '@/lib/diagnostics'
import { getCatalogEntry, sanitizeModelDirName, type InstalledModelInfo } from '@/lib/embedder'
import {
  listLocalModelUsers,
  removeLocalModel,
  type LocalModelUser,
  type RemoveLocalModelResult,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { formatRemoveRefusal } from './remove-local-model-copy'
import type { RemoveLocalModelDialogProps } from './remove-local-model-dialog'

type RemoveStatus = RemoveLocalModelDialogProps['status']

/** The catalog's display name when the id is a catalog id, else the id. */
export function localModelLabel(model: InstalledModelInfo): string {
  return getCatalogEntry(model.id)?.displayName ?? model.id
}

/**
 * A row's Remove dialog (model-management.md → Removal): the stories that use the model are read
 * first and the dialog opens once they land, so a failed read opens nothing; `Remove` runs the
 * funnel and closes on success, or keeps the dialog with the line.
 */
export function useRemoveLocalModel(
  model: InstalledModelInfo,
  remove: (modelId: string) => Promise<RemoveLocalModelResult> = removeLocalModel,
  listUsers: (modelId: string) => Promise<LocalModelUser[]> = listLocalModelUsers,
): { dialogProps: RemoveLocalModelDialogProps; openDialog: () => Promise<void> } {
  const [open, setOpen] = useState(false)
  const [users, setUsers] = useState<LocalModelUser[]>([])
  const [status, setStatus] = useState<RemoveStatus>({ phase: 'idle' })
  // Read synchronously, so a second press returns before it reaches the funnel.
  const pendingRef = useRef(false)
  const usersRequest = useRef(0)
  const modelId = model.id
  const modelLabel = localModelLabel(model)
  const folder = sanitizeModelDirName(modelId)
  // Folder-compared: a damaged row's id is rebuilt from its folder name, which is lowercased.
  const isAppDefault = appSettingsStore.useAppSettings(
    (s) =>
      (s.defaultStorySettings.embeddingBackend ?? 'local') === 'local' &&
      s.embeddingModelId != null &&
      sanitizeModelDirName(s.embeddingModelId) === folder,
  )

  const openDialog = useCallback(async () => {
    if (pendingRef.current) return
    usersRequest.current += 1
    const request = usersRequest.current
    const read = await attempt(() => listUsers(modelId))
    if (request !== usersRequest.current) return
    if (!read.ok) {
      logger.error('embedder.remove_users_read_failed', {
        modelId,
        error: messageOf(read.error),
      })
      toast.error(t('settings:embedding.remove.checkFailed'))
      return
    }
    setUsers(read.value)
    setStatus({ phase: 'idle' })
    setOpen(true)
  }, [listUsers, modelId])

  const onOpenChange = useCallback((next: boolean) => {
    if (!next && pendingRef.current) return
    if (!next) usersRequest.current += 1
    setOpen(next)
  }, [])

  const confirm = useCallback(async () => {
    if (pendingRef.current) return
    pendingRef.current = true
    setStatus({ phase: 'pending' })
    const outcome = await attempt(() => remove(modelId))
    pendingRef.current = false
    if (!outcome.ok) {
      logger.error('embedder.remove_threw', { modelId, error: messageOf(outcome.error) })
      setStatus({
        phase: 'failed',
        message: t('settings:embedding.remove.failed', { message: messageOf(outcome.error) }),
      })
      return
    }
    const result = outcome.value
    if (result.status === 'removed') {
      setStatus({ phase: 'idle' })
      setOpen(false)
      return
    }
    if (result.status === 'refused') {
      setStatus({ phase: 'refused', message: formatRemoveRefusal(modelLabel, result.refusal) })
      return
    }
    setStatus({
      phase: 'failed',
      message: t('settings:embedding.remove.failed', { message: result.message }),
    })
  }, [remove, modelId, modelLabel])

  return {
    dialogProps: {
      open,
      onOpenChange,
      modelLabel,
      users,
      isAppDefault,
      status,
      onConfirm: () => void confirm(),
    },
    openDialog,
  }
}
