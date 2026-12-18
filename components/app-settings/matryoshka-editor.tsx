import { useId, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react'
import {
  Platform,
  Pressable,
  View,
  type PressableProps,
  type TextInputKeyPressEvent,
} from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { SwitchRow } from '@/components/compounds/switch-row'
import { ProbeFailureText, type ProbeFailure } from '@/components/embedder/probe-failure-text'
import { Button } from '@/components/ui/button'
import { useChipHitSlop } from '@/components/ui/hit-slop'
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { AppSettingsStaleStoreError, type ProviderEmbeddingDimResult } from '@/lib/actions'
import type { CapabilityOverride, ProviderCapabilities } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import {
  parseMatryoshkaRungs,
  planMatryoshkaWrite,
  type MatryoshkaFooterAction,
  type MatryoshkaOverrideWrite,
  type RungParseResult,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { matryoshkaBadge, matryoshkaSecondaryAction } from './matryoshka-badge'
import { RowEditor, type RowEditorHandle } from './row-editor'
import type { WindowWriteOutcome } from './window-editor'

export type MatryoshkaEditorProps = {
  modelId: string
  detected: ProviderCapabilities | undefined
  override: CapabilityOverride | undefined
  /** The merged `embeddingDim`; undefined until probed. */
  nativeDim: number | undefined
  /** Non-null disables `Probe now` with this copy (unsaved key, endpoint or headers). */
  probeDisabledReason: string | null
  onProbe: () => Promise<ProviderEmbeddingDimResult>
  onWrite: (change: MatryoshkaOverrideWrite) => Promise<WindowWriteOutcome>
  editorRef?: Ref<RowEditorHandle>
  onEditorOpenChange?: (open: boolean) => void
}

type MatryoshkaBadge = ReturnType<typeof matryoshkaBadge>
type MatryoshkaWrite = 'save' | 'secondary'
type MatryoshkaDraft = { enabled: boolean; draft: string }
type ProbeState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'failed'; failure: ProbeFailure }

const IDLE: ProbeState = { status: 'idle' }
const GLYPH = '🪆'

const SECONDARY_LABEL = {
  'reset-to-detected': 'settings:providers.matryoshka.resetToDetected',
  clear: 'settings:providers.matryoshka.clear',
} as const

const BADGE_CLASS = cn(
  'h-control-xs w-control-xs items-center justify-center rounded-sm border',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
const ON_SURFACE = cn(
  'border-border-strong bg-bg-sunken active:opacity-90',
  Platform.select({ web: 'hover:opacity-90' }),
)
const OFF_SURFACE = cn(
  'border-border active:bg-tint-press',
  Platform.select({ web: 'hover:bg-tint-hover' }),
)

function rungsLabel(rungs: readonly number[]): string {
  return rungs.length > 0 ? rungs.join(', ') : t('settings:providers.matryoshka.noDims')
}

function badgeName(badge: MatryoshkaBadge, nativeDim: number | undefined): string {
  const rungs = rungsLabel(badge.rungs)
  if (badge.mismatch) {
    return t('settings:providers.matryoshka.mismatch', { rungs, native: nativeDim })
  }
  switch (badge.state) {
    case 'detected':
      return t('settings:providers.matryoshka.detected', { rungs })
    case 'set-by-you':
      return t('settings:providers.matryoshka.setByYou', { rungs })
    case 'unconfigured':
      return t('settings:providers.matryoshka.unconfigured')
    case 'disabled-by-you':
      return t('settings:providers.matryoshka.disabledByYou')
  }
}

function rungReason(result: Extract<RungParseResult, { ok: false }>): string {
  switch (result.reason) {
    case 'empty':
      return t('settings:providers.matryoshka.reasons.empty')
    case 'not-integer':
      return t('settings:providers.matryoshka.reasons.notInteger', { token: result.token })
    case 'not-positive':
      return t('settings:providers.matryoshka.reasons.notPositive', { token: result.token })
    case 'not-below-native':
      return t('settings:providers.matryoshka.reasons.notBelowNative', {
        native: result.nativeDim,
        offending: result.offending.join(', '),
      })
  }
}

function sameRungs(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((rung, index) => rung === b[index])
}

function sameDraft(a: MatryoshkaDraft | null, b: MatryoshkaDraft | null): boolean {
  if (a === null || b === null) return a === b
  return a.enabled === b.enabled && a.draft === b.draft
}

/** The Save the footer offers, or null while the draft is invalid or matches what's stored. */
function footerSave(
  enabled: boolean,
  storedOn: boolean,
  parsed: RungParseResult,
  storedRungs: readonly number[],
): MatryoshkaFooterAction | null {
  if (!enabled) return storedOn ? { kind: 'save', enabled: false } : null
  if (!parsed.ok) return null
  if (storedOn && sameRungs(parsed.rungs, storedRungs)) return null
  return { kind: 'save', enabled: true, rungs: parsed.rungs }
}

async function probeOutcome(
  onProbe: () => Promise<ProviderEmbeddingDimResult>,
  modelId: string,
): Promise<ProbeState> {
  try {
    const result = await onProbe()
    return result.ok
      ? IDLE
      : { status: 'failed', failure: { kind: result.kind, message: result.message } }
  } catch (error) {
    // The dimension landed (C2): the copy is stale, the probe didn't fail.
    if (error instanceof AppSettingsStaleStoreError) {
      toast.warning(t('settings:save.stale'))
      return IDLE
    }
    const message = redactSecretsInText(messageOf(error))
    logger.error('action_layer.app_settings_probe_failed', { modelId, error: message })
    return { status: 'failed', failure: { kind: 'save', message } }
  }
}

function reportUnseenProbeFailure(modelId: string, failure: ProbeFailure): void {
  logger.warn('embedder.matryoshka_probe_failed_unseen', {
    modelId,
    kind: failure.kind,
    error: failure.message,
  })
  toast.error(t(`settings:embedderDefault.testFailed.${failure.kind}` as const))
}

type MatryoshkaChipProps = Omit<PressableProps, 'children'> & {
  badge: MatryoshkaBadge
  name: string
  ref?: Ref<View>
}

/** Rendered `asChild` under the editor's trigger: the slot's ref and press handler land here. */
function MatryoshkaChip({
  badge,
  name,
  className,
  ...slotProps
}: MatryoshkaChipProps): ReactElement {
  const hitSlop = useChipHitSlop()
  const on = badge.state === 'detected' || badge.state === 'set-by-you'
  const marked = badge.state === 'set-by-you' || badge.state === 'disabled-by-you'
  return (
    <Pressable
      testID="model-matryoshka-badge"
      accessibilityRole="button"
      aria-label={name}
      hitSlop={hitSlop}
      className={cn(
        BADGE_CLASS,
        on ? ON_SURFACE : OFF_SURFACE,
        badge.mismatch && 'border-warning',
        className,
      )}
      {...slotProps}
    >
      <Text size="sm" className={on ? undefined : 'opacity-40'}>
        {GLYPH}
      </Text>
      {marked ? (
        <View
          testID="matryoshka-badge-mark"
          aria-hidden
          className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-accent"
        />
      ) : null}
      {badge.mismatch ? (
        <View
          testID="matryoshka-badge-warning"
          aria-hidden
          className="absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-warning"
        />
      ) : null}
    </Pressable>
  )
}

/**
 * An embedding row's `🪆` badge and its editor (app-settings.md → Models — split by capability).
 * Writes and the probe are the caller's and hold the editor open. A failure shows inline, or toasts
 * if the editor closed first: a write's even when it reopened, a probe's only if it stayed closed.
 */
export function MatryoshkaEditor({
  modelId,
  detected,
  override,
  nativeDim,
  probeDisabledReason,
  onProbe,
  onWrite,
  editorRef,
  onEditorOpenChange,
}: MatryoshkaEditorProps): ReactElement {
  const actionSize = useTier() === 'phone' ? 'md' : 'sm'
  const editor = useRef<RowEditorHandle>(null)
  const writing = useRef(false)
  const probing = useRef(false)
  const isOpen = useRef(false)
  // Counts opens: a write acts on the editor only if no close and reopen came between.
  const session = useRef(0)
  const fieldId = useId()
  const switchBoxId = useId()
  const badge = matryoshkaBadge(detected, override, nativeDim)
  const storedOn = (override?.matryoshkaSupported ?? detected?.matryoshkaSupported) === true
  const stored: MatryoshkaDraft = { enabled: storedOn, draft: badge.rungs.join(', ') }
  // Null until the user edits this session: the editor shows what's stored, so a write landing
  // after a close and reopen shows in it instead of a pre-write copy a Save would write back.
  const [edited, setEdited] = useState<MatryoshkaDraft | null>(null)
  const { enabled, draft } = edited ?? stored
  // The user's edit right now; a write compares it with its start, and a store change is no edit.
  const live = useRef<MatryoshkaDraft | null>(null)
  const [busy, setBusy] = useState<MatryoshkaWrite | null>(null)
  const [failed, setFailed] = useState(false)
  const [probe, setProbe] = useState<ProbeState>(IDLE)

  useImperativeHandle(editorRef, () => ({
    open: () => editor.current?.open(),
    close: () => editor.current?.close() ?? Promise.resolve(),
    whenGone: () => editor.current?.whenGone() ?? Promise.resolve(),
  }))

  const parsed = parseMatryoshkaRungs(draft, nativeDim)
  const saveAction = footerSave(enabled, storedOn, parsed, badge.rungs)
  const secondary = matryoshkaSecondaryAction(detected, override)
  const invalidReason = enabled && !parsed.ok ? rungReason(parsed) : undefined
  // An empty draft disables Save with its reason; a red line before any typing would scold.
  const fieldError = enabled && !parsed.ok && parsed.reason !== 'empty' ? invalidReason : undefined
  const name = badgeName(badge, nativeDim)

  const edit = (change: Partial<MatryoshkaDraft>) => {
    const next = { ...(live.current ?? stored), ...change }
    live.current = next
    setEdited(next)
  }

  // Each open starts from what's stored, with no error left from the last one.
  const changeOpen = (open: boolean) => {
    isOpen.current = open
    if (open) {
      session.current += 1
      live.current = null
      setEdited(null)
      setFailed(false)
      if (!probing.current) setProbe(IDLE)
    }
    onEditorOpenChange?.(open)
  }

  // Chromium blurs a button the moment it disables: the field takes focus, or with the switch off
  // and no field shown, the switch, which is always mounted.
  const keepFocus = () => {
    if (Platform.OS !== 'web') return
    const target =
      document.getElementById(fieldId) ??
      document.getElementById(switchBoxId)?.querySelector<HTMLElement>('[role="switch"]')
    target?.focus()
  }

  const write = async (kind: MatryoshkaWrite, change: MatryoshkaOverrideWrite) => {
    if (writing.current) return
    writing.current = true
    const started = session.current
    const startedDraft = live.current
    keepFocus()
    setBusy(kind)
    setFailed(false)
    let outcome: WindowWriteOutcome
    try {
      outcome = await onWrite(change)
    } catch {
      outcome = 'failed'
    }
    writing.current = false
    setBusy(null)
    const sameSession = isOpen.current && session.current === started
    if (outcome === 'failed') {
      if (sameSession) setFailed(true)
      else toast.error(t('settings:immediate.failed.setMatryoshka'))
    } else if (sameSession && sameDraft(live.current, startedDraft)) {
      void editor.current?.close()
    }
  }

  const save = () => {
    if (saveAction === null) return
    void write('save', planMatryoshkaWrite(detected, saveAction))
  }

  const runProbe = async () => {
    if (probing.current || probeDisabledReason !== null) return
    probing.current = true
    keepFocus()
    setProbe({ status: 'running' })
    const next = await probeOutcome(onProbe, modelId)
    probing.current = false
    // A reopen during the probe kept its running line, so only a closed editor misses the failure.
    if (next.status === 'failed' && !isOpen.current) reportUnseenProbeFailure(modelId, next.failure)
    setProbe(next)
  }

  // RN-Web blurs after Enter whatever `submitBehavior` says, dropping focus out of the editor.
  const submitOnWeb = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
    event.preventDefault?.()
    save()
  }

  return (
    <ReasonTooltip reason={name}>
      <RowEditor
        ref={editor}
        title={t('settings:providers.matryoshka.title', { model: modelId })}
        trigger={<MatryoshkaChip badge={badge} name={name} />}
        onOpenChange={changeOpen}
        holdOpen={busy !== null || probe.status === 'running'}
        actions={
          <>
            {secondary !== null ? (
              <Button
                variant="secondary"
                size={actionSize}
                disabled={busy === 'save'}
                loading={busy === 'secondary'}
                onPress={() =>
                  void write('secondary', planMatryoshkaWrite(detected, { kind: 'reset' }))
                }
              >
                <Text>{t(SECONDARY_LABEL[secondary])}</Text>
              </Button>
            ) : null}
            <Button
              variant="primary"
              size={actionSize}
              disabled={saveAction === null || busy === 'secondary'}
              disabledReason={invalidReason}
              loading={busy === 'save'}
              onPress={save}
            >
              <Text>{t('settings:providers.matryoshka.save')}</Text>
            </Button>
          </>
        }
      >
        <View className="gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text size="sm">
              {nativeDim === undefined
                ? t('settings:providers.matryoshka.nativeUnprobed')
                : t('settings:providers.matryoshka.nativeProbed', { dim: nativeDim })}
            </Text>
            {nativeDim === undefined ? (
              <Button
                variant="secondary"
                size={actionSize}
                disabled={probeDisabledReason !== null}
                disabledReason={probeDisabledReason ?? undefined}
                loading={probe.status === 'running'}
                onPress={() => void runProbe()}
              >
                <Text>{t('settings:providers.matryoshka.probeNow')}</Text>
              </Button>
            ) : null}
          </View>
          {/* Mounted before any probe, so a screen reader announces its line when it appears. */}
          <View role="status" aria-live="polite" collapsable={false}>
            {probe.status === 'running' ? (
              <Text size="xs" variant="muted">
                {t('settings:providers.matryoshka.probing')}
              </Text>
            ) : null}
            {probe.status === 'failed' ? <ProbeFailureText failure={probe.failure} /> : null}
          </View>
        </View>
        <View nativeID={switchBoxId}>
          <SwitchRow
            label={t('settings:providers.matryoshka.enable')}
            hint={t('settings:providers.matryoshka.disclaimer')}
            checked={enabled}
            onCheckedChange={(next) => edit({ enabled: next })}
          />
        </View>
        {enabled ? (
          <View className="gap-1">
            <FormRow
              label={t('settings:providers.matryoshka.dimsLabel')}
              stacked
              error={fieldError}
            >
              <Input
                nativeID={fieldId}
                aria-label={t('settings:providers.matryoshka.dimsLabel')}
                value={draft}
                onChangeText={(next) => edit({ draft: next })}
                placeholder={t('settings:providers.matryoshka.dimsPlaceholder')}
                autoCapitalize="none"
                autoCorrect={false}
                aria-invalid={fieldError !== undefined}
                onSubmitEditing={save}
                onKeyPress={submitOnWeb}
                submitBehavior="submit"
                returnKeyType="done"
                // font-mono's stack reaches an Android TextInput as an array and crashes it.
                className="web:font-mono"
              />
            </FormRow>
            {nativeDim === undefined ? (
              <Text size="xs" variant="muted">
                {t('settings:providers.matryoshka.unprobedHint')}
              </Text>
            ) : null}
          </View>
        ) : null}
        {/* Mounted before any write, so a screen reader announces the line when it appears. */}
        <View role="status" aria-live="polite" collapsable={false}>
          {failed ? (
            <Text size="xs" className="text-danger">
              {t('settings:providers.matryoshka.writeFailed')}
            </Text>
          ) : null}
        </View>
      </RowEditor>
    </ReasonTooltip>
  )
}
