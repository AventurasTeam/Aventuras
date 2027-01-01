import type { ResolveFailureKind } from '@/lib/ai'
import { t } from '@/lib/i18n'
import type { ClassifierPanelRead } from '@/lib/pipeline'
import { oneLine } from '@/lib/text'

export type ClassifierPanelState =
  | { kind: 'loading' }
  | { kind: 'unreadable' }
  | { kind: 'running' }
  | { kind: 'held' }
  /** `reason`: the bare stored error, null when none is stored. `owed`: the next Send runs a pass. */
  | { kind: 'failed'; reason: string | null; owed: boolean }
  | { kind: 'idle'; lastRunAt: number | null; readThrough: number | null; waiting: number }

/** classifier.md → Status block. */
export function classifierPanelState(
  read: ClassifierPanelRead | null,
  live: { passLive: boolean; readFailed: boolean },
): ClassifierPanelState {
  if (live.passLive) return { kind: 'running' }
  if (live.readFailed) return { kind: 'unreadable' }
  if (read === null) return { kind: 'loading' }
  const { status, waiting, work } = read
  if (work === 'held') return { kind: 'held' }
  // A pass live at the read and ended since: the read its settle asks for replaces this one.
  if (status.state === 'running') return { kind: 'running' }
  if (status.state === 'failed') {
    return { kind: 'failed', reason: status.lastError, owed: work === 'pass' }
  }
  return {
    kind: 'idle',
    lastRunAt: status.lastSuccessAt,
    // 0 is no entry's number: an edit of the opening clamps the watermark there.
    readThrough: status.processedThrough === 0 ? null : status.processedThrough,
    waiting,
  }
}

export type RunNowInput = {
  panel: ClassifierPanelState['kind']
  /** The open story is this one, on the branch the panel reads. */
  openOnBranch: boolean
  editBlocked: boolean
  gateReason: string | undefined
  /** The pass this block started is out; false while a prompt waits. */
  starting: boolean
}

export type RunNowState = { disabled: boolean; reason: string | undefined }

/** classifier.md → Manual override; the first match wins. */
export function runNowState({
  panel,
  openOnBranch,
  editBlocked,
  gateReason,
  starting,
}: RunNowInput): RunNowState {
  if (editBlocked) return { disabled: true, reason: gateReason }
  if (starting || panel === 'loading' || panel === 'running') {
    return { disabled: true, reason: undefined }
  }
  if (panel === 'held') {
    return { disabled: true, reason: t('storySettings:memory.classifier.runNow.held') }
  }
  if (!openOnBranch) {
    return { disabled: true, reason: t('storySettings:memory.classifier.runNow.notOpen') }
  }
  return { disabled: false, reason: undefined }
}

const RESOLVER_REASON = {
  'no-profile-assigned': 'storySettings:memory.classifier.status.reason.noProfileAssigned',
  'profile-missing': 'storySettings:memory.classifier.status.reason.profileMissing',
  'no-model-selected': 'storySettings:memory.classifier.status.reason.noModelSelected',
  'provider-missing': 'storySettings:memory.classifier.status.reason.providerMissing',
  'override-provider-missing':
    'storySettings:memory.classifier.status.reason.overrideProviderMissing',
} as const satisfies Record<ResolveFailureKind, string>

function isResolverCode(reason: string): reason is ResolveFailureKind {
  return Object.hasOwn(RESOLVER_REASON, reason)
}

/** The stored error as it stands inside `Last run failed: ….`; null when it is blank. */
export function failedReasonText(reason: string): string | null {
  if (isResolverCode(reason)) return t(RESOLVER_REASON[reason])
  const text = oneLine(reason).replace(/[. ]+$/, '')
  return text === '' ? null : text
}
