import { useRouter, type Href } from 'expo-router'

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

import type { EmbedderGateBlockedReason } from './finish'

// Routed by the act the user must perform, not by reason alone: fixing an install
// is the embedding-models tab's job, and everything else is a *selection*, which
// lives on the memory tab next to the backend picker. Reason alone would send a
// provider-backend user with no model name to the local ONNX catalog.
const INSTALL_TAB = '/settings?tab=embedding-models' as Href
const SELECT_TAB = '/settings?tab=memory' as Href
const PROVIDERS_TAB = '/settings?tab=providers' as Href

export function embedGateAction(reason: EmbedderGateBlockedReason): {
  href: Href
  labelKey:
    | 'wizard:embedGate.openEmbeddingModels'
    | 'wizard:embedGate.openProviders'
    | 'wizard:embedGate.openSettings'
} {
  if (reason === 'model-not-installed' || reason === 'model-files-missing') {
    return { href: INSTALL_TAB, labelKey: 'wizard:embedGate.openEmbeddingModels' }
  }
  // The provider is already selected — the missing endpoint is only editable on
  // the provider form, so the memory tab would be a dead end.
  if (reason === 'provider-missing-endpoint') {
    return { href: PROVIDERS_TAB, labelKey: 'wizard:embedGate.openProviders' }
  }
  return { href: SELECT_TAB, labelKey: 'wizard:embedGate.openSettings' }
}

const BODY_KEY_BY_REASON = {
  'no-model': 'wizard:embedGate.body.no-model',
  'model-not-installed': 'wizard:embedGate.body.model-not-installed',
  'missing-local-integration': 'wizard:embedGate.body.missing-local-integration',
  'no-provider': 'wizard:embedGate.body.no-provider',
  'provider-cannot-embed': 'wizard:embedGate.body.provider-cannot-embed',
  'provider-missing-endpoint': 'wizard:embedGate.body.provider-missing-endpoint',
} as const satisfies Record<Exclude<EmbedderGateBlockedReason, 'model-files-missing'>, string>

type EmbedderGateBlockedProps = {
  reason: EmbedderGateBlockedReason
  backend: 'local' | 'provider'
  /** The files a damaged install lacks; set with `model-files-missing`. */
  missingFiles?: string[]
  /** The install's manifest is unreadable; set with `model-files-missing`. */
  corruptMeta?: boolean
}

export function embedGateBody({
  reason,
  backend,
  missingFiles = [],
  corruptMeta = false,
}: EmbedderGateBlockedProps): string {
  if (reason === 'model-files-missing') {
    // Nothing missing yet not ready: the manifest itself can't be trusted.
    return corruptMeta || missingFiles.length === 0
      ? t('wizard:embedGate.body.model-damaged')
      : t('wizard:embedGate.body.model-files-missing', { files: missingFiles.join(', ') })
  }
  // 'no-model' is the one reason whose copy depends on the backend: local means
  // "pick a model", provider means "type a model name".
  if (backend === 'provider' && reason === 'no-model') {
    return t('wizard:embedGate.body.no-model-provider')
  }
  return t(BODY_KEY_BY_REASON[reason])
}

// Modal over the wizard shell (autosave-continue precedent) rather than a
// fullscreen takeover. The gate stays hard: every exit leaves the wizard —
// Escape / system back resolve to router.back(), never into the steps.
export function EmbedderGateBlocked(props: EmbedderGateBlockedProps) {
  const router = useRouter()
  const action = embedGateAction(props.reason)
  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) router.back()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('wizard:embedGate.title')}</AlertDialogTitle>
          <AlertDialogDescription>{embedGateBody(props)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('wizard:embedGate.back')}</Text>
            </Button>
          </AlertDialogCancel>
          <Button onPress={() => router.push(action.href)}>
            <Text>{t(action.labelKey)}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export type { EmbedderGateBlockedProps }

type EmbedderGateUnresolvedProps = {
  message: string
  onRetry: () => void
}

// Distinct from EmbedderGateBlocked: the embedder may well be fine and we
// simply couldn't read the installed list, so the affordance is Retry rather
// than a settings route that wouldn't fix the underlying cause.
export function EmbedderGateUnresolved({ message, onRetry }: EmbedderGateUnresolvedProps) {
  const router = useRouter()
  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) router.back()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('wizard:embedGate.unresolved.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('wizard:embedGate.unresolved.body', { error: message })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('wizard:embedGate.back')}</Text>
            </Button>
          </AlertDialogCancel>
          <Button onPress={onRetry}>
            <Text>{t('wizard:embedGate.unresolved.retry')}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export type { EmbedderGateUnresolvedProps }
