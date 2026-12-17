import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react-native'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { Platform, Pressable, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { OverflowMenu, type OverflowMenuEntry } from '@/components/compounds/overflow-menu'
import { AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { Input } from '@/components/ui/input'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { Textarea } from '@/components/ui/textarea'
import { useTier } from '@/hooks/use-tier'
import type { CatalogRefreshResult } from '@/lib/actions'
import { hasFetchedModelList, type CatalogFailure, type TestProviderResult } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { providerTypeSupportsEmbedding } from '@/lib/embedder'
import { relativeTimeLabel, t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { cn } from '@/lib/utils'

import { batchLimitFault } from './batch-limit-draft'
import { ModelSection, type ModelListHandlers, type ModelSectionHandle } from './model-section'
import {
  effectiveApiKey,
  maskApiKey,
  parseCustomHeadersText,
  providerDraftFault,
  providerDraftTouchesWire,
  providerWireFault,
  replaceKey,
  testValueFor,
  type ProviderCardDraft,
  type ProviderDraftField,
} from './provider-card-draft'
import { providerFaultReason } from './provider-card-reasons'

export type ProviderCardRefreshOutcome = CatalogRefreshResult | { ok: false; kind: 'toasted' }

export type ProviderCardProps = {
  provider: ProviderInstance
  draft: ProviderCardDraft
  onDraftChange: (next: ProviderCardDraft) => void
  /** The `Embedding batch limit` field's draft, held by the panel and keyed to this provider. */
  batchLimitDraft: string
  onBatchLimitDraftChange: (raw: string) => void
  isDefault: boolean
  /** Bumped by the panel to focus the display name; 0 means none yet. */
  focusNameRequest: number
  onRename: () => void
  onSetDefault: () => void
  onClearModelCache: () => void
  onRefresh: () => Promise<ProviderCardRefreshOutcome>
  onTest: (value: ProviderInstance, signal: AbortSignal) => Promise<TestProviderResult>
  /** Each model control's write, bound to this provider; the card calls none of them itself. */
  modelHandlers: ModelListHandlers
  /** The Text and Embedding sections' handles, for a settings link's landing. */
  sectionRefs?: { text?: Ref<ModelSectionHandle>; embedding?: Ref<ModelSectionHandle> }
  /** Clock for the head row; stories pin it. */
  now?: () => number
}

type TestState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: TestProviderResult }
  | { status: 'threw' }

type RefreshState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'failed'; failure: CatalogFailure }

type KeyAction = 'edit' | 'remove' | 'undo'

type LineTone = 'muted' | 'success' | 'danger'
type Line = { text: string; tone: LineTone }

const LINE_TONE: Record<LineTone, string> = {
  muted: 'text-fg-muted',
  success: 'text-success',
  danger: 'text-danger',
}

// What Test sends, less what can't change the request: a padded endpoint, an empty replacement,
// headers text that parses to the same headers in another layout or order.
function wireSignature(provider: ProviderInstance, draft: ProviderCardDraft): string {
  const parsed = parseCustomHeadersText(draft.customHeadersText)
  const headers = parsed.ok
    ? { parsed: Object.entries(parsed.headers ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)) }
    : { text: draft.customHeadersText }
  return JSON.stringify([effectiveApiKey(provider, draft), draft.endpoint.trim(), headers])
}

function storedRefreshSignature(provider: ProviderInstance): string {
  return JSON.stringify([
    provider.apiKey,
    provider.endpoint ?? null,
    provider.customHeaders ?? null,
    provider.cachedAt ?? null,
  ])
}

function testResultLine(result: TestProviderResult): Line {
  if (result.ok) return { text: t('settings:providers.card.test.ok'), tone: 'success' }
  switch (result.kind) {
    case 'auth':
      return {
        text: t('settings:providers.card.test.auth', { status: result.status }),
        tone: 'danger',
      }
    case 'http':
      return {
        text: t('settings:providers.card.test.http', { status: result.status }),
        tone: 'danger',
      }
    case 'network':
      return { text: t('settings:providers.card.test.network'), tone: 'danger' }
    case 'timeout':
      return { text: t('settings:providers.card.test.timeout'), tone: 'danger' }
    case 'empty':
      return { text: t('settings:providers.card.test.empty'), tone: 'danger' }
  }
}

function testLine(state: TestState): Line | null {
  switch (state.status) {
    case 'idle':
      return null
    case 'running':
      return { text: t('settings:providers.card.test.running'), tone: 'muted' }
    case 'threw':
      return { text: t('settings:providers.card.test.failed'), tone: 'danger' }
    case 'done':
      return testResultLine(state.result)
  }
}

// `superseded` wrote nothing and the card already shows the newer state; `toasted` was toasted.
function refreshFailureOf(outcome: ProviderCardRefreshOutcome): CatalogFailure | null {
  if (outcome.ok || outcome.kind === 'superseded' || outcome.kind === 'toasted') return null
  return outcome
}

function refreshDisabledReason(
  refresh: RefreshState,
  provider: ProviderInstance,
  draft: ProviderCardDraft,
): string | undefined {
  if (refresh.status === 'running') return t('settings:providers.card.refresh.running')
  if (providerDraftTouchesWire(provider, draft)) {
    return t('settings:providers.card.refresh.saveFirst')
  }
  return undefined
}

function refreshFailureLine(failure: CatalogFailure): string {
  switch (failure.kind) {
    case 'auth':
      return t('settings:providers.card.refresh.failed.auth')
    case 'http':
      return t('settings:providers.card.refresh.failed.http', { status: failure.status })
    case 'network':
      return t('settings:providers.card.refresh.failed.network')
    case 'timeout':
      return t('settings:providers.card.refresh.failed.timeout')
  }
}

function Disclosure({
  label,
  summary,
  open,
  onToggle,
  isPhone,
  children,
}: {
  label: string
  summary?: string
  open: boolean
  onToggle: () => void
  isPhone: boolean
  children: ReactNode
}) {
  return (
    <View className="rounded-md border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(
          'flex-row items-center gap-2 px-3 py-2',
          isPhone ? 'min-h-touch' : 'min-h-control-md',
        )}
      >
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" className="font-medium">
          {label}
        </Text>
        {summary !== undefined ? (
          <Text size="xs" variant="muted" numberOfLines={1} className="flex-1 font-mono">
            {summary}
          </Text>
        ) : null}
      </Pressable>
      {open ? <View className="gap-2 border-t border-border px-3 py-3">{children}</View> : null}
    </View>
  )
}

/** One provider's `AccordionItem`: render it inside an `Accordion`, whose `value` says which are open. */
export function ProviderCard({
  provider,
  draft,
  onDraftChange,
  batchLimitDraft,
  onBatchLimitDraftChange,
  isDefault,
  focusNameRequest,
  onRename,
  onSetDefault,
  onClearModelCache,
  onRefresh,
  onTest,
  modelHandlers,
  sectionRefs,
  now = Date.now,
}: ProviderCardProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const isCompatible = provider.type === 'openai-compatible'
  const typeName = t(`settings:providers.types.${provider.type}`)
  const nameFieldId = useId()

  const [endpointOpen, setEndpointOpen] = useState(false)
  const [headersOpen, setHeadersOpen] = useState(false)
  const [batchLimitOpen, setBatchLimitOpen] = useState(false)
  const [testState, setTestState] = useState<TestState>({ status: 'idle' })
  const [refresh, setRefresh] = useState<RefreshState>({ status: 'idle' })
  const testRun = useRef<AbortController | null>(null)
  const [keyFocus, setKeyFocus] = useState({ mountKey: 0, pending: false })

  // Synced during render, so a Rename mounts a fresh name field that takes focus.
  const [nameFocus, setNameFocus] = useState({
    seen: focusNameRequest,
    mountKey: 0,
    pending: false,
  })
  if (focusNameRequest !== nameFocus.seen) {
    setNameFocus(
      focusNameRequest === 0
        ? { ...nameFocus, seen: 0, pending: false }
        : { seen: focusNameRequest, mountKey: nameFocus.mountKey + 1, pending: true },
    )
  }

  // A result line describes the values Test sent: a change to them clears it.
  const wire = wireSignature(provider, draft)
  const [seenWire, setSeenWire] = useState(wire)
  if (wire !== seenWire) {
    setSeenWire(wire)
    setTestState({ status: 'idle' })
  }
  // Layout, not passive: the abort lands in the commit, before a settling Test can paint a line.
  useLayoutEffect(() => () => testRun.current?.abort(), [wire])

  // A refresh failure describes the stored values it fetched with, and the list it left.
  const stored = storedRefreshSignature(provider)
  const [seenStored, setSeenStored] = useState(stored)
  if (stored !== seenStored) {
    setSeenStored(stored)
    if (refresh.status === 'failed') setRefresh({ status: 'idle' })
  }
  const storedNow = useRef(stored)
  useLayoutEffect(() => {
    storedNow.current = stored
  }, [stored])

  // On web the menu the same press closed hands focus back to its trigger a tick later.
  useEffect(() => {
    if (!nameFocus.pending || Platform.OS !== 'web') return
    const timer = setTimeout(() => {
      document.getElementById(nameFieldId)?.focus()
      setNameFocus((current) => ({ ...current, pending: false }))
    }, 0)
    return () => clearTimeout(timer)
  }, [nameFocus.pending, nameFieldId])

  const keyMode = draft.key.mode
  const keyActionsId = useId()
  // A pressed Remove or Undo unmounts, and on web focus would fall to the page: it goes to the
  // control now in its place, once the key mode the press set has rendered.
  const keyActionFocus = useRef<KeyAction | null>(null)
  useLayoutEffect(() => {
    const target = keyActionFocus.current
    keyActionFocus.current = null
    if (target === null || Platform.OS !== 'web') return
    document.getElementById(`${keyActionsId}-${target}`)?.focus()
  }, [keyMode, keyActionsId])

  const change = (patch: Partial<ProviderCardDraft>) => onDraftChange({ ...draft, ...patch })

  const settleNameFocus = () => {
    if (Platform.OS !== 'web' && nameFocus.pending) setNameFocus({ ...nameFocus, pending: false })
  }

  const settleKeyFocus = () => {
    if (keyFocus.pending) setKeyFocus({ ...keyFocus, pending: false })
  }

  const editKey = () => {
    setKeyFocus({ mountKey: keyFocus.mountKey + 1, pending: true })
    change({ key: replaceKey(draft.key, '') })
  }

  const removeKey = () => {
    keyActionFocus.current = 'undo'
    change({ key: { mode: 'removed' } })
  }

  const undoKey = () => {
    keyActionFocus.current = keyMode === 'removed' ? 'remove' : 'edit'
    change({ key: { mode: 'stored' } })
  }

  const runTest = () => {
    testRun.current?.abort()
    const controller = new AbortController()
    testRun.current = controller
    setTestState({ status: 'running' })
    void onTest(testValueFor(provider, draft), controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setTestState({ status: 'done', result })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        logger.error('action_layer.app_settings_test_failed', {
          providerId: provider.id,
          type: provider.type,
          error: redactSecretsInText(messageOf(error)),
        })
        setTestState({ status: 'threw' })
      },
    )
  }

  const runRefresh = () => {
    const startedWith = stored
    setRefresh({ status: 'running' })
    void onRefresh().then(
      (outcome) => {
        const failure = refreshFailureOf(outcome)
        // Stored values saved mid-refresh weren't what failed: the line would name the old ones.
        const describesStored = storedNow.current === startedWith
        setRefresh(
          failure === null || !describesStored ? { status: 'idle' } : { status: 'failed', failure },
        )
      },
      (error: unknown) => {
        logger.error('action_layer.app_settings_refresh_failed', {
          providerId: provider.id,
          error: redactSecretsInText(messageOf(error)),
        })
        setRefresh({ status: 'idle' })
      },
    )
  }

  const fault = providerDraftFault(provider, draft)
  const wireFault = providerWireFault(provider, draft)
  const errorFor = (field: ProviderDraftField): string | undefined => {
    if (fault?.field === field) return providerFaultReason(fault)
    if (wireFault?.field === field) return providerFaultReason(wireFault)
    return undefined
  }
  const endpointError = errorFor('endpoint')
  const headersError = errorFor('customHeaders')
  const batchFault = batchLimitFault(batchLimitDraft)
  const batchError =
    batchFault === null ? undefined : t(`settings:providers.batchLimit.faults.${batchFault}`)

  const keyValue = effectiveApiKey(provider, draft)
  const keyStatus =
    keyValue === ''
      ? t(
          isCompatible
            ? 'settings:providers.card.key.emptyOptional'
            : 'settings:providers.card.key.notSet',
        )
      : maskApiKey(keyValue)
  const line = testLine(testState)

  const refreshReason = refreshDisabledReason(refresh, provider, draft)
  const modelsMeta =
    hasFetchedModelList(provider) && provider.cachedAt !== undefined
      ? t('settings:providers.card.models.cached', {
          count: provider.cachedModels?.length ?? 0,
          when: relativeTimeLabel(provider.cachedAt, now()),
        })
      : t('settings:providers.card.models.notFetched')

  const menuEntries: OverflowMenuEntry[] = [
    { key: 'rename', label: t('settings:providers.card.menu.rename'), onPress: onRename },
    ...(isDefault
      ? []
      : [
          {
            key: 'set-default',
            label: t('settings:providers.card.menu.setDefault'),
            onPress: onSetDefault,
          },
        ]),
    {
      key: 'clear-model-cache',
      label: t('settings:providers.card.menu.clearModelCache'),
      onPress: onClearModelCache,
    },
  ]

  const endpointInput = (
    <Input
      value={draft.endpoint}
      onChangeText={(endpoint) => change({ endpoint })}
      placeholder={t(
        isCompatible
          ? 'settings:providers.card.endpoint.placeholder'
          : 'settings:providers.card.endpoint.overridePlaceholder',
      )}
      accessibilityLabel={t('settings:providers.draft.fields.endpoint')}
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType="url"
      aria-invalid={endpointError !== undefined}
      // font-mono's stack reaches an Android TextInput as an array and crashes it, so this card's
      // inputs take it on web only.
      className="web:font-mono"
    />
  )

  return (
    <AccordionItem
      testID={`provider-card-${provider.id}`}
      value={provider.id}
      className="mb-3.5 rounded-md border border-border bg-bg-raised"
    >
      {/* The menu is the trigger's sibling: the trigger is a button on web, and a control
          nested inside it is invalid markup. */}
      <View className="flex-row items-center gap-2 px-3">
        {/* The trigger's flex participant is the primitive's Header, so this View owns the growth. */}
        <View className="min-w-0 flex-1">
          <AccordionTrigger
            aria-label={t('settings:providers.card.headerLabel', {
              name: provider.displayName,
              type: typeName,
            })}
            className={cn('items-center py-2', isPhone ? 'min-h-touch' : 'min-h-control-md')}
          >
            <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
              <Text size="sm" className="font-medium">
                {provider.displayName}
              </Text>
              <Tag>{typeName}</Tag>
              {isDefault ? (
                <Text size="xs" className="text-accent">
                  {t('settings:providers.card.defaultBadge')}
                </Text>
              ) : null}
            </View>
          </AccordionTrigger>
        </View>
        <OverflowMenu
          label={t('settings:providers.card.menu.label', { name: provider.displayName })}
          entries={menuEntries}
        />
      </View>

      <AccordionContent className="gap-4 border-t border-border px-3 pt-3">
        {isCompatible ? (
          <View className="rounded-md border border-border bg-bg-base px-3 py-2">
            <Text size="sm" variant="secondary">
              {t('settings:providers.card.compatibleNote')}
            </Text>
          </View>
        ) : null}

        <FormRow
          label={t('settings:providers.draft.fields.displayName')}
          error={errorFor('displayName')}
        >
          <Input
            key={`name-${nameFocus.mountKey}`}
            nativeID={nameFieldId}
            value={draft.displayName}
            onChangeText={(displayName) => change({ displayName })}
            autoFocus={nameFocus.pending}
            onFocus={settleNameFocus}
            accessibilityLabel={t('settings:providers.draft.fields.displayName')}
            aria-invalid={errorFor('displayName') !== undefined}
          />
        </FormRow>

        {isCompatible ? (
          <FormRow
            label={t('settings:providers.draft.fields.endpoint')}
            required
            error={endpointError}
          >
            {endpointInput}
          </FormRow>
        ) : null}

        <FormRow
          label={t('settings:providers.draft.fields.apiKey')}
          hint={isCompatible ? t('settings:providers.card.key.optionalHint') : undefined}
          error={errorFor('apiKey')}
        >
          <View className="gap-2">
            <View className="flex-row flex-wrap items-center gap-2">
              {keyMode === 'replaced' ? null : (
                <>
                  <Text
                    size="sm"
                    className={keyValue === '' ? 'italic text-fg-muted' : 'font-mono'}
                  >
                    {keyStatus}
                  </Text>
                  <Button
                    nativeID={`${keyActionsId}-edit`}
                    variant="ghost"
                    size="sm"
                    onPress={editKey}
                  >
                    <Text>
                      {keyValue === ''
                        ? t('settings:providers.card.key.add')
                        : t('settings:providers.card.key.edit')}
                    </Text>
                  </Button>
                </>
              )}
              {keyMode === 'stored' && keyValue !== '' ? (
                <Button
                  nativeID={`${keyActionsId}-remove`}
                  variant="ghost"
                  size="sm"
                  onPress={removeKey}
                >
                  <Text>{t('settings:providers.card.key.remove')}</Text>
                </Button>
              ) : null}
              {keyMode !== 'stored' ? (
                <Button
                  nativeID={`${keyActionsId}-undo`}
                  variant="ghost"
                  size="sm"
                  onPress={undoKey}
                >
                  <Text>{t('settings:providers.card.key.undo')}</Text>
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                disabled={wireFault !== null}
                disabledReason={wireFault === null ? undefined : providerFaultReason(wireFault)}
                onPress={runTest}
              >
                <Text>{t('settings:providers.card.test.button')}</Text>
              </Button>
            </View>
            <View className={cn(keyMode !== 'replaced' && 'hidden')}>
              <Input
                key={`key-${keyFocus.mountKey}`}
                secureTextEntry
                value={draft.key.mode === 'replaced' ? draft.key.value : ''}
                onChangeText={(value) => change({ key: replaceKey(draft.key, value) })}
                autoFocus={keyFocus.pending}
                onFocus={settleKeyFocus}
                placeholder={t('settings:providers.card.key.inputPlaceholder')}
                accessibilityLabel={t('settings:providers.card.key.inputLabel')}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                aria-invalid={errorFor('apiKey') !== undefined}
                className="web:font-mono"
              />
            </View>
            {/* Focus stays on Test: a region mounted before the run announces its line. Empty, it
                cancels the row's gap. */}
            <View
              role="status"
              aria-live="polite"
              // Android may flatten a layout-only view away, and its live region with it.
              collapsable={false}
              className={cn(line === null && '-mt-2')}
            >
              {line !== null ? (
                <Text size="sm" className={LINE_TONE[line.tone]}>
                  {line.text}
                </Text>
              ) : null}
            </View>
          </View>
        </FormRow>

        {isCompatible ? null : (
          <Disclosure
            label={t('settings:providers.card.endpoint.override')}
            summary={draft.endpoint.trim() === '' ? undefined : draft.endpoint.trim()}
            open={endpointOpen}
            onToggle={() => setEndpointOpen(!endpointOpen)}
            isPhone={isPhone}
          >
            <Text size="xs" variant="muted">
              {t('settings:providers.card.endpoint.overrideNote')}
            </Text>
            {endpointInput}
            {endpointError !== undefined ? (
              <Text size="xs" className="text-danger">
                {endpointError}
              </Text>
            ) : null}
          </Disclosure>
        )}

        <Disclosure
          label={t('settings:providers.draft.fields.customHeaders')}
          open={headersOpen}
          onToggle={() => setHeadersOpen(!headersOpen)}
          isPhone={isPhone}
        >
          <Text size="xs" variant="muted">
            {t('settings:providers.card.headers.note')}
          </Text>
          <Textarea
            value={draft.customHeadersText}
            onChangeText={(customHeadersText) => change({ customHeadersText })}
            placeholder={t(
              isCompatible
                ? 'settings:providers.card.headers.placeholderCompatible'
                : 'settings:providers.card.headers.placeholderNative',
            )}
            accessibilityLabel={t('settings:providers.draft.fields.customHeaders')}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            rows={4}
            aria-invalid={headersError !== undefined}
            className="text-xs web:font-mono"
          />
          {headersError !== undefined ? (
            <Text size="xs" className="text-danger">
              {headersError}
            </Text>
          ) : null}
        </Disclosure>

        {providerTypeSupportsEmbedding(provider.type) ? (
          <Disclosure
            label={t('settings:providers.batchLimit.heading')}
            summary={
              provider.embedBatchTokenLimit === undefined
                ? undefined
                : t('settings:providers.batchLimit.summary', {
                    tokens: provider.embedBatchTokenLimit,
                  })
            }
            open={batchLimitOpen}
            onToggle={() => setBatchLimitOpen(!batchLimitOpen)}
            isPhone={isPhone}
          >
            <FormRow label={t('settings:providers.batchLimit.label')} stacked error={batchError}>
              <Input
                value={batchLimitDraft}
                onChangeText={onBatchLimitDraftChange}
                placeholder={t('settings:providers.batchLimit.placeholder')}
                accessibilityLabel={t('settings:providers.batchLimit.label')}
                inputMode="numeric"
                keyboardType="number-pad"
                autoCorrect={false}
                aria-invalid={batchError !== undefined}
                className="web:font-mono"
              />
            </FormRow>
            <Text size="xs" variant="muted">
              {t('settings:providers.batchLimit.help')}
            </Text>
          </Disclosure>
        ) : null}

        <View className="gap-1 border-t border-border pt-3">
          <View className="flex-row items-center gap-2">
            <Text size="sm" className="font-medium">
              {t('settings:providers.card.models.heading')}
            </Text>
            <Text size="xs" variant="muted" className="flex-1">
              {modelsMeta}
            </Text>
            <IconAction
              icon={RefreshCw}
              size="sm"
              label={t('settings:providers.card.refresh.label')}
              disabled={refreshReason !== undefined}
              disabledReason={refreshReason}
              onPress={runRefresh}
            />
          </View>
          {/* Mounted before a failure, so its line is announced; Android maps no live region from
              role alert. Empty, it cancels the row's gap. */}
          <View
            role="alert"
            aria-live="assertive"
            // Android may flatten a layout-only view away, and its live region with it.
            collapsable={false}
            className={cn(refresh.status !== 'failed' && '-mt-1')}
          >
            {refresh.status === 'failed' ? (
              <Text size="xs" className="text-danger">
                {refreshFailureLine(refresh.failure)}
              </Text>
            ) : null}
          </View>
          <View className="gap-1 pt-1">
            <ModelSection
              provider={provider}
              kind="text"
              handlers={modelHandlers}
              testID="model-section-text"
              ref={sectionRefs?.text}
            />
            <ModelSection
              provider={provider}
              kind="embedding"
              handlers={modelHandlers}
              wireDirty={providerDraftTouchesWire(provider, draft)}
              testID="model-section-embedding"
              ref={sectionRefs?.embedding}
            />
          </View>
        </View>
      </AccordionContent>
    </AccordionItem>
  )
}
