import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { EffectiveDimPicker } from '@/components/embedder/effective-dim-picker'
import { ProbeFailureText, type ProbeFailure } from '@/components/embedder/probe-failure-text'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import { useTier } from '@/hooks/use-tier'
import {
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  commitProviderEmbedderDefault,
  probeProviderEmbeddingDim,
  setDefaultEffectiveDim,
  setEmbedderDefaults,
  type ProviderEmbedderCommitResult,
  type ProviderEmbeddingDimResult,
} from '@/lib/actions'
import { resolveModelCapabilities } from '@/lib/ai'
import { db, runInTransaction } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import {
  clampEffectiveDim,
  dimLadder,
  disclosureVisible,
  getCatalogEntry,
  isInstalledModelReady,
  suggestedDim,
  testInstalledModel,
  type EmbedderTestResult,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { appSettingsStore, type AppSettingsSnapshot } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import {
  nonBlankId,
  parseProviderModelOptionValue,
  providerEmbeddingOptions,
  providerModelOptionValue,
  type ProviderModelPick,
} from './embedder-default-options'

const ctx = { db, runInTransaction }

type EmbedderDefaultCardProps = {
  /** Switches App Settings to the Embedding models tab (host-owned nav). */
  onManage?: () => void
  /** Defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Defaults to lib/embedder's testInstalledModel. */
  testLocal?: (model: InstalledModelInfo) => Promise<EmbedderTestResult>
  /** Defaults to setEmbedderDefaults({ backend: 'local', modelId, providerId: null }). */
  commitLocal?: (modelId: string) => Promise<void>
  /** Probes, then commits only on ok; defaults to commitProviderEmbedderDefault(pick, ctx). */
  commitProvider?: (pick: ProviderModelPick) => Promise<ProviderEmbedderCommitResult>
  /** Defaults to probeProviderEmbeddingDim(pick, ctx). */
  probeProvider?: (pick: ProviderModelPick) => Promise<ProviderEmbeddingDimResult>
  /** Defaults to setDefaultEffectiveDim(dim, the provider default shown, ctx); null removes it. */
  setEffectiveDim?: (dim: number | null, shown: ProviderModelPick) => Promise<void>
}

type ProviderPickState =
  | { status: 'idle' }
  | { status: 'probing'; pick: ProviderModelPick }
  | { status: 'failed'; pick: ProviderModelPick; failure: ProbeFailure }
  | { status: 'stale'; pick: ProviderModelPick }

type TestState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: ProviderEmbeddingDimResult | ({ ok: false } & ProbeFailure) }
  | { status: 'stale' }

type SaveNoticeKind = 'stale' | 'refused' | 'failed'

type StoredEmbedder = {
  backend: 'local' | 'provider'
  providerId: string | null
  modelId: string | null
}

const IDLE_PICK: ProviderPickState = { status: 'idle' }
const IDLE_TEST: TestState = { status: 'idle' }

function commitLocalDefault(modelId: string): Promise<void> {
  return setEmbedderDefaults({ backend: 'local', modelId, providerId: null }, ctx)
}

function commitProviderDefault(pick: ProviderModelPick): Promise<ProviderEmbedderCommitResult> {
  return commitProviderEmbedderDefault(pick, ctx)
}

function probeProviderDefault(pick: ProviderModelPick): Promise<ProviderEmbeddingDimResult> {
  return probeProviderEmbeddingDim(pick, ctx)
}

function setEffectiveDimDefault(dim: number | null, shown: ProviderModelPick): Promise<void> {
  return setDefaultEffectiveDim(dim, { backend: 'provider', ...shown }, ctx)
}

function storedEmbedderOf(settings: AppSettingsSnapshot): StoredEmbedder {
  return {
    backend: settings.defaultStorySettings.embeddingBackend ?? 'local',
    providerId: settings.embeddingProviderId,
    modelId: settings.embeddingModelId,
  }
}

function sameEmbedder(a: StoredEmbedder, b: StoredEmbedder): boolean {
  return a.backend === b.backend && a.providerId === b.providerId && a.modelId === b.modelId
}

/** What the wizard pre-selects: the stored dim when the model serves it, else the suggestion. */
function shownEffectiveDim(
  stored: number | undefined,
  nativeDim: number | undefined,
  suggestion: number | null,
): number | null {
  return clampEffectiveDim(stored ?? null, nativeDim) ?? suggestion
}

async function providerCommitOutcome(
  commit: (pick: ProviderModelPick) => Promise<ProviderEmbedderCommitResult>,
  pick: ProviderModelPick,
): Promise<ProviderPickState> {
  const outcome = await attempt(() => commit(pick))
  if (outcome.ok) {
    const result = outcome.value
    // Superseded: a newer default write won, and the store shows it; nothing failed.
    return result.ok || result.kind === 'superseded'
      ? IDLE_PICK
      : { status: 'failed', pick, failure: { kind: result.kind, message: result.message } }
  }
  // C2: a stale store is a landed write, never a failure.
  if (outcome.error instanceof AppSettingsStaleStoreError) return { status: 'stale', pick }
  const message = messageOf(outcome.error)
  logger.error('embedder.default_commit_failed', {
    providerId: pick.providerId,
    modelId: pick.modelId,
    error: redactSecretsInText(message),
  })
  // Probes return their failures, so a throw here is a write that didn't land.
  return { status: 'failed', pick, failure: { kind: 'save', message } }
}

// The card closed while the pick probed, so its inline failure has nowhere to show.
function reportUnseenPickFailure(pick: ProviderModelPick, failure: ProbeFailure): void {
  logger.warn('embedder.default_pick_failed_unseen', {
    providerId: pick.providerId,
    modelId: pick.modelId,
    kind: failure.kind,
    error: redactSecretsInText(failure.message),
  })
  toast.error(t(`settings:embedderDefault.testFailed.${failure.kind}` as const))
}

async function testOutcome(
  run: () => Promise<ProviderEmbeddingDimResult>,
  fields: Record<string, unknown>,
): Promise<TestState> {
  const outcome = await attempt(run)
  if (outcome.ok) return { status: 'done', result: outcome.value }
  if (outcome.error instanceof AppSettingsStaleStoreError) return { status: 'stale' }
  const message = messageOf(outcome.error)
  logger.error('embedder.default_test_failed', { ...fields, error: redactSecretsInText(message) })
  return { status: 'done', result: { ok: false, kind: 'save', message } }
}

async function saveNotice(
  write: () => Promise<void>,
  logKind: Parameters<typeof logger.error>[0],
  fields: Record<string, unknown>,
): Promise<SaveNoticeKind | null> {
  const outcome = await attempt(write)
  if (outcome.ok) return null
  if (outcome.error instanceof AppSettingsStaleStoreError) return 'stale'
  // Refused for a default the row no longer holds: nothing written, the stale copy's case.
  if (outcome.error instanceof AppSettingsStaleViewError) {
    logger.warn('embedder.default_write_refused', { ...fields, error: messageOf(outcome.error) })
    return 'refused'
  }
  logger.error(logKind, { ...fields, error: messageOf(outcome.error) })
  return 'failed'
}

function SaveNotice({ notice }: { notice: SaveNoticeKind }) {
  return notice === 'stale' || notice === 'refused' ? (
    <Text size="sm" className="text-warning">
      {notice === 'stale'
        ? t('settings:save.stale')
        : t('settings:embedderDefault.effectiveDimStale')}
    </Text>
  ) : (
    <Text size="sm" className="text-danger">
      {t('settings:save.failed')}
    </Text>
  )
}

function TestRow({
  disabled,
  onPress,
  testState,
}: {
  disabled: boolean
  onPress: () => void
  testState: TestState
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-3">
      <Button variant="secondary" size="sm" disabled={disabled} onPress={onPress}>
        <Text>
          {testState.status === 'running'
            ? t('settings:embedderDefault.testing')
            : t('settings:embedderDefault.testButton')}
        </Text>
      </Button>
      {testState.status === 'done' ? (
        testState.result.ok ? (
          <Text size="sm" className="text-success">
            {t('settings:embedderDefault.testOk', {
              dim: testState.result.dim,
              ms: testState.result.ms,
            })}
          </Text>
        ) : (
          <ProbeFailureText failure={testState.result} />
        )
      ) : testState.status === 'stale' ? (
        <SaveNotice notice="stale" />
      ) : null}
    </View>
  )
}

export function EmbedderDefaultCard({
  onManage,
  listInstalled,
  testLocal = testInstalledModel,
  commitLocal = commitLocalDefault,
  commitProvider = commitProviderDefault,
  probeProvider = probeProviderDefault,
  setEffectiveDim = setEffectiveDimDefault,
}: EmbedderDefaultCardProps) {
  const backend = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.embeddingBackend ?? 'local',
  )
  const embeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const embeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const storedEffectiveDim = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.effectiveDim,
  )
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const platform = useTier() === 'phone' ? 'mobile' : 'desktop'

  const {
    installed,
    state: installedState,
    refresh: refreshInstalled,
  } = useInstalledModels(listInstalled)

  // The toggle only switches the list shown; it follows the stored backend whenever that changes.
  const [toggle, setToggle] = useState({ stored: backend, shown: backend })
  if (toggle.stored !== backend) setToggle({ stored: backend, shown: backend })
  const shownBackend = toggle.stored === backend ? toggle.shown : backend

  const commitRun = useRef(0)
  const [providerPick, setProviderPick] = useState<ProviderPickState>(IDLE_PICK)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const localRun = useRef(0)
  const [localNotice, setLocalNotice] = useState<SaveNoticeKind | null>(null)

  const testRun = useRef(0)
  const [testState, setTestState] = useState<TestState>(IDLE_TEST)

  const dimRun = useRef(0)
  // Holds the picked dim until its write settles, so a landed keystroke never rewrites the draft.
  const [dimPending, setDimPending] = useState<{ dim: number | null } | null>(null)
  const [dimNotice, setDimNotice] = useState<SaveNoticeKind | null>(null)

  // A Test or effective-dim write started for another default never lands on this one.
  useEffect(() => {
    testRun.current += 1
    dimRun.current += 1
    setTestState(IDLE_TEST)
    setDimPending(null)
    setDimNotice(null)
  }, [backend, embeddingProviderId, embeddingModelId])

  const readyInstalls = (installed ?? []).filter(isInstalledModelReady)
  const localOptions: SelectOption[] = readyInstalls.map((model) => ({
    value: model.id,
    label: getCatalogEntry(model.id)?.displayName ?? model.id,
  }))
  const storedLocalId =
    backend === 'local' && nonBlankId(embeddingModelId) ? embeddingModelId : null
  const defaultInstall = readyInstalls.find((model) => model.id === storedLocalId)
  // Only a listing that has landed can say the stored default isn't there.
  const notInstalledId =
    installedState.status === 'ready' && storedLocalId !== null && defaultInstall === undefined
      ? storedLocalId
      : null

  const providerOptions = providerEmbeddingOptions(providers)
  const storedPair: ProviderModelPick | null =
    backend === 'provider' && nonBlankId(embeddingProviderId) && nonBlankId(embeddingModelId)
      ? { providerId: embeddingProviderId, modelId: embeddingModelId }
      : null
  const storedPairProviderId = storedPair?.providerId
  const storedPairModelId = storedPair?.modelId
  // A stale pick says the store missed its write; a later refresh that holds the pick ends that.
  useEffect(() => {
    setProviderPick((current) =>
      current.status === 'stale' &&
      current.pick.providerId === storedPairProviderId &&
      current.pick.modelId === storedPairModelId
        ? IDLE_PICK
        : current,
    )
  }, [storedPairProviderId, storedPairModelId])
  const storedListed =
    storedPair !== null &&
    providerOptions.some((option) => option.value === providerModelOptionValue(storedPair))
  const storedProviderName =
    storedPair !== null
      ? (providers.find((provider) => provider.id === storedPair.providerId)?.displayName ??
        storedPair.providerId)
      : null
  const committing = providerPick.status === 'probing'
  const shownPick =
    providerPick.status !== 'idle'
      ? providerPick.pick
      : shownBackend === 'provider'
        ? storedPair
        : null

  const storedCaps =
    storedPair !== null
      ? resolveModelCapabilities(storedPair.providerId, storedPair.modelId, providers)
      : undefined
  // The row belongs to the stored model, so it shows only while the picker shows that model.
  const dimRowCaps =
    providerPick.status === 'idle' &&
    storedListed &&
    disclosureVisible({ embeddingBackend: 'provider' }, storedCaps)
      ? storedCaps
      : undefined
  const suggestion = suggestedDim(dimLadder(storedCaps), platform)
  const dimValue =
    dimPending !== null
      ? dimPending.dim
      : shownEffectiveDim(storedEffectiveDim, storedCaps?.embeddingDim, suggestion)

  const runProviderCommit = async (pick: ProviderModelPick) => {
    commitRun.current += 1
    const run = commitRun.current
    testRun.current += 1
    setTestState(IDLE_TEST)
    setProviderPick({ status: 'probing', pick })
    const next = await providerCommitOutcome(commitProvider, pick)
    if (run !== commitRun.current) return
    if (!mounted.current) {
      if (next.status === 'failed') reportUnseenPickFailure(pick, next.failure)
      return
    }
    // A refresh that already holds the pick means the store is not stale after all.
    const caughtUp = sameEmbedder(storedEmbedderOf(appSettingsStore.getAppSettings()), {
      backend: 'provider',
      ...pick,
    })
    setProviderPick(next.status === 'stale' && caughtUp ? IDLE_PICK : next)
  }

  const onProviderPick = (value: string) => {
    const pick = parseProviderModelOptionValue(value)
    if (pick !== null) void runProviderCommit(pick)
  }

  const onLocalPick = async (modelId: string) => {
    localRun.current += 1
    const run = localRun.current
    setLocalNotice(null)
    const notice = await saveNotice(() => commitLocal(modelId), 'embedder.default_save_failed', {
      modelId,
    })
    if (run === localRun.current) setLocalNotice(notice)
  }

  const onBackendChange = (next: string) => {
    if (next !== 'local' && next !== 'provider') return
    commitRun.current += 1
    localRun.current += 1
    testRun.current += 1
    setToggle({ stored: backend, shown: next })
    setProviderPick(IDLE_PICK)
    setLocalNotice(null)
    setTestState(IDLE_TEST)
  }

  // The reset effect bumps the token; the live read catches a change it hasn't run for yet.
  const applyTest = (run: number, ranFor: StoredEmbedder, next: TestState) => {
    if (run !== testRun.current) return
    if (!sameEmbedder(storedEmbedderOf(appSettingsStore.getAppSettings()), ranFor)) return
    setTestState(next)
  }

  const onTest = async () => {
    testRun.current += 1
    const run = testRun.current
    const ranFor = storedEmbedderOf(appSettingsStore.getAppSettings())
    if (shownBackend === 'local') {
      if (defaultInstall === undefined) return
      const install = defaultInstall
      setTestState({ status: 'running' })
      applyTest(run, ranFor, await testOutcome(() => testLocal(install), { modelId: install.id }))
      // The recorded outcome reaches every row that shows it only through a fresh listing.
      refreshInstalled()
      return
    }
    if (storedPair === null) return
    const pair = storedPair
    setTestState({ status: 'running' })
    applyTest(
      run,
      ranFor,
      await testOutcome(() => probeProvider(pair), {
        providerId: pair.providerId,
        modelId: pair.modelId,
      }),
    )
  }

  const onPickDim = async (dim: number | null) => {
    if (storedPair === null) return
    const shown = storedPair
    dimRun.current += 1
    const run = dimRun.current
    setDimPending({ dim })
    setDimNotice(null)
    const notice = await saveNotice(
      () => setEffectiveDim(dim, shown),
      'embedder.default_effective_dim_failed',
      { dim, ...shown },
    )
    if (run !== dimRun.current) return
    setDimPending(null)
    setDimNotice(notice)
  }

  const backendOptions: SelectOption[] = [
    { value: 'local', label: t('settings:embedderDefault.backendLocal') },
    { value: 'provider', label: t('settings:embedderDefault.backendProvider') },
  ]

  return (
    <View className="gap-4">
      <Heading level={2} size="sm">
        {t('settings:embedderDefault.heading')}
      </Heading>
      <Text variant="muted" size="sm">
        {t('settings:embedderDefault.intro')}
      </Text>

      <View className="gap-2">
        <Text size="sm" variant="muted">
          {t('settings:embedderDefault.backendLabel')}
        </Text>
        <Select
          options={backendOptions}
          value={shownBackend}
          onValueChange={onBackendChange}
          mode="segment"
          label={t('settings:embedderDefault.backendLabel')}
          disabled={committing}
        />
      </View>

      {shownBackend === 'local' ? (
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text size="sm" variant="muted">
              {t('settings:embedderDefault.localModelLabel')}
            </Text>
            {onManage ? (
              <Button variant="ghost" size="sm" onPress={onManage}>
                <Text>{t('settings:embedderDefault.manageLink')}</Text>
              </Button>
            ) : null}
          </View>
          {localOptions.length > 0 ? (
            <Select
              options={localOptions}
              value={defaultInstall?.id ?? ''}
              onValueChange={(modelId) => void onLocalPick(modelId)}
              label={t('settings:embedderDefault.localModelLabel')}
              disabled={committing}
            />
          ) : installedState.status === 'error' ? (
            <Text size="sm" className="text-danger">
              {t('settings:embedderDefault.localListFailed')}
            </Text>
          ) : installedState.status === 'loading' ? (
            <Text size="sm" variant="muted">
              {t('settings:embedderDefault.localLoading')}
            </Text>
          ) : (
            <Text size="sm" variant="muted">
              {t('settings:embedderDefault.localEmptyState')}
            </Text>
          )}
          {notInstalledId !== null ? (
            <Text size="sm" className="text-warning">
              {t('settings:embedderDefault.notInstalled', { id: notInstalledId })}
            </Text>
          ) : null}
          {localNotice !== null ? <SaveNotice notice={localNotice} /> : null}
          <TestRow
            disabled={testState.status === 'running' || defaultInstall === undefined}
            onPress={() => void onTest()}
            testState={testState}
          />
        </View>
      ) : (
        <View className="gap-3">
          <View className="gap-2">
            <Text size="sm" variant="muted">
              {t('settings:embedderDefault.modelSelectLabel')}
            </Text>
            {providerOptions.length > 0 ? (
              <Select
                mode="dropdown"
                options={providerOptions}
                value={shownPick !== null ? providerModelOptionValue(shownPick) : ''}
                onValueChange={onProviderPick}
                placeholder={t('settings:embedderDefault.modelSelectPlaceholder')}
                label={t('settings:embedderDefault.modelSelectLabel')}
                disabled={committing}
              />
            ) : (
              <Text size="sm" variant="muted">
                {t('settings:embedderDefault.providerEmptyState')}
              </Text>
            )}
            {providerPick.status === 'probing' ? (
              <Text size="sm" variant="muted">
                {t('settings:embedderDefault.probing')}
              </Text>
            ) : null}
            {providerPick.status === 'failed' ? (
              <View className="gap-2">
                <ProbeFailureText failure={providerPick.failure} />
                {/* Select drops a re-pick of its own value, so a failed pick retries here; a
                    removed provider's id never returns, so its pick can't succeed again. */}
                {providerPick.failure.kind === 'provider-removed' ? null : (
                  <View className="flex-row">
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => void runProviderCommit(providerPick.pick)}
                    >
                      <Text>{t('settings:embedderDefault.retry')}</Text>
                    </Button>
                  </View>
                )}
              </View>
            ) : null}
            {providerPick.status === 'stale' ? <SaveNotice notice="stale" /> : null}
            {storedPair !== null && !storedListed ? (
              <Text size="sm" className="text-warning">
                {t('settings:embedderDefault.providerNotAvailable', {
                  model: storedPair.modelId,
                  provider: storedProviderName,
                })}
              </Text>
            ) : null}
          </View>
          <TestRow
            disabled={
              testState.status === 'running' || providerPick.status !== 'idle' || !storedListed
            }
            onPress={() => void onTest()}
            testState={testState}
          />
          {dimRowCaps !== undefined ? (
            <View className="gap-2">
              <Text size="sm" variant="muted">
                {t('settings:embedderDefault.effectiveDimLabel')}
              </Text>
              <EffectiveDimPicker
                testID="embedder-default-effective-dim"
                capabilities={dimRowCaps}
                modelKey={storedPair === null ? '' : providerModelOptionValue(storedPair)}
                value={dimValue}
                suggestion={suggestion}
                // Each onChange is a stored write: a typed dim lands once, when it's committed.
                commitCustomOn="blur"
                onChange={(dim) => void onPickDim(dim)}
              />
              <Text size="xs" variant="muted">
                {t('settings:embedderDefault.effectiveDimHelp')}
              </Text>
              {dimNotice !== null ? <SaveNotice notice={dimNotice} /> : null}
            </View>
          ) : null}
        </View>
      )}
    </View>
  )
}

export type { EmbedderDefaultCardProps }
