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

import { formatRemoveRefusal } from './remove-local-model-copy'
import type { RemoveLocalModelDialogProps } from './remove-local-model-dialog'

type RemovePhase = RemoveLocalModelDialogProps['phase']

/** A curated install's catalog display name, else its id. */
export function localModelLabel(model: InstalledModelInfo): string {
  return getCatalogEntry(model.id)?.displayName ?? model.id
}

/**
 * A row's Remove dialog (model-management.md → Removal): opening reads the stories that use the
 * model; `Remove` runs the funnel and closes on success, or keeps the dialog with the line.
 */
export function useRemoveLocalModel(
  model: InstalledModelInfo,
  remove: (modelId: string) => Promise<RemoveLocalModelResult> = removeLocalModel,
  listUsers: (modelId: string) => Promise<LocalModelUser[]> = listLocalModelUsers,
): { dialogProps: RemoveLocalModelDialogProps; openDialog: () => void } {
  const [open, setOpen] = useState(false)
  const [users, setUsers] = useState<LocalModelUser[] | null>(null)
  const [phase, setPhase] = useState<RemovePhase>('idle')
  const [message, setMessage] = useState<string | null>(null)
  // Read synchronously, so a second press returns before it reaches the funnel.
  const pendingRef = useRef(false)
  const usersRequest = useRef(0)
  const modelId = model.id
  const modelLabel = localModelLabel(model)
  const folder = sanitizeModelDirName(modelId)
  // Folder-compared: a damaged row's derived id is the lowercase folder name.
  const isAppDefault = appSettingsStore.useAppSettings(
    (s) =>
      (s.defaultStorySettings.embeddingBackend ?? 'local') === 'local' &&
      s.embeddingModelId != null &&
      sanitizeModelDirName(s.embeddingModelId) === folder,
  )

  const openDialog = useCallback(() => {
    if (pendingRef.current) return
    usersRequest.current += 1
    const request = usersRequest.current
    setUsers(null)
    setPhase('idle')
    setMessage(null)
    setOpen(true)
    void attempt(() => listUsers(modelId)).then((read) => {
      if (request !== usersRequest.current) return
      if (!read.ok) {
        logger.warn('embedder.remove_users_read_failed', { modelId, error: messageOf(read.error) })
      }
      setUsers(read.ok ? read.value : [])
    })
  }, [listUsers, modelId])

  const onOpenChange = useCallback((next: boolean) => {
    if (!next && pendingRef.current) return
    if (!next) usersRequest.current += 1
    setOpen(next)
  }, [])

  const confirm = useCallback(async () => {
    if (pendingRef.current) return
    pendingRef.current = true
    setPhase('pending')
    setMessage(null)
    const outcome = await attempt(() => remove(modelId))
    pendingRef.current = false
    if (!outcome.ok) {
      logger.error('embedder.remove_threw', { modelId, error: messageOf(outcome.error) })
      setPhase('failed')
      setMessage(t('settings:embedding.remove.failed', { message: messageOf(outcome.error) }))
      return
    }
    const result = outcome.value
    if (result.status === 'removed') {
      setPhase('idle')
      setOpen(false)
      return
    }
    if (result.status === 'refused') {
      setPhase('refused')
      setMessage(formatRemoveRefusal(modelLabel, result.refusal))
      return
    }
    setPhase('failed')
    setMessage(t('settings:embedding.remove.failed', { message: result.message }))
  }, [remove, modelId, modelLabel])

  return {
    dialogProps: {
      open,
      onOpenChange,
      modelLabel,
      users,
      isAppDefault,
      phase,
      message,
      onConfirm: () => void confirm(),
    },
    openDialog,
  }
}
