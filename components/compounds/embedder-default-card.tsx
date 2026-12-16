import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { ProbeFailureText, type ProbeFailure } from '@/components/embedder/probe-failure-text'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import {
  AppSettingsStaleStoreError,
  commitProviderEmbedderDefault,
  probeProviderEmbeddingDim,
  setEmbedderDefaults,
  type ProviderEmbeddingDimResult,
  type RunEmbedderProbe,
} from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  getCatalogEntry,
  isInstalledModelReady,
  testEmbedder,
  testInstalledModel,
  type EmbedderTestResult,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import {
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
  commitProvider?: (pick: ProviderModelPick) => Promise<ProviderEmbeddingDimResult>
  /** The provider Test's probe runner; defaults to lib/embedder's testEmbedder. */
  runTest?: RunEmbedderProbe
}

type ProviderPickState =
  | { status: 'idle' }
  | { status: 'probing'; pick: ProviderModelPick }
  | { status: 'failed'; pick: ProviderModelPick; failure: ProbeFailure }
  | { status: 'stale'; pick: ProviderModelPick }

type TestState = 'idle' | 'running' | ProviderEmbeddingDimResult

type SaveNoticeKind = 'stale' | 'failed'

const IDLE_PICK: ProviderPickState = { status: 'idle' }

function commitLocalDefault(modelId: string): Promise<void> {
  return setEmbedderDefaults({ backend: 'local', modelId, providerId: null }, ctx)
}

function commitProviderDefault(pick: ProviderModelPick): Promise<ProviderEmbeddingDimResult> {
  return commitProviderEmbedderDefault(pick, ctx)
}

function nonBlank(id: string | null): id is string {
  return id != null && id.trim() !== ''
}

async function providerCommitOutcome(
  commit: (pick: ProviderModelPick) => Promise<ProviderEmbeddingDimResult>,
  pick: ProviderModelPick,
): Promise<ProviderPickState> {
  const outcome = await attempt(() => commit(pick))
  if (outcome.ok) {
    const result = outcome.value
    return result.ok
      ? IDLE_PICK
      : { status: 'failed', pick, failure: { kind: result.kind, message: result.message } }
  }
  // C2: a stale store is a landed write, never a failure.
  if (outcome.error instanceof AppSettingsStaleStoreError) return { status: 'stale', pick }
  const message = messageOf(outcome.error)
  logger.error('embedder.default_commit_failed', {
    providerId: pick.providerId,
    modelId: pick.modelId,
    error: message,
  })
  return { status: 'failed', pick, failure: { kind: 'init', message } }
}

async function saveNotice(
  write: () => Promise<void>,
  logKind: Parameters<typeof logger.error>[0],
  fields: Record<string, unknown>,
): Promise<SaveNoticeKind | null> {
  const outcome = await attempt(write)
  if (outcome.ok) return null
  if (outcome.error instanceof AppSettingsStaleStoreError) return 'stale'
  logger.error(logKind, { ...fields, error: messageOf(outcome.error) })
  return 'failed'
}

function SaveNotice({ notice }: { notice: SaveNoticeKind }) {
  return notice === 'stale' ? (
    <Text size="sm" className="text-warning">
      {t('settings:save.stale')}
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
          {testState === 'running'
            ? t('settings:embedderDefault.testing')
            : t('settings:embedderDefault.testButton')}
        </Text>
      </Button>
      {testState !== 'idle' && testState !== 'running' ? (
        testState.ok ? (
          <Text size="sm" className="text-success">
            {t('settings:embedderDefault.testOk', { dim: testState.dim, ms: testState.ms })}
          </Text>
        ) : (
          <ProbeFailureText failure={testState} />
        )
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
  runTest = testEmbedder,
}: EmbedderDefaultCardProps) {
  const backend = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.embeddingBackend ?? 'local',
  )
  const embeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const embeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const providers = appSettingsStore.useAppSettings((s) => s.providers)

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
  const [localNotice, setLocalNotice] = useState<SaveNoticeKind | null>(null)

  const [testState, setTestState] = useState<TestState>('idle')
  useEffect(() => setTestState('idle'), [backend, embeddingModelId, embeddingProviderId])

  const readyInstalls = (installed ?? []).filter(isInstalledModelReady)
  const localOptions: SelectOption[] = readyInstalls.map((model) => ({
    value: model.id,
    label: getCatalogEntry(model.id)?.displayName ?? model.id,
  }))
  const storedLocalId = backend === 'local' && nonBlank(embeddingModelId) ? embeddingModelId : null
  const defaultInstall = readyInstalls.find((model) => model.id === storedLocalId)
  // Only a listing that has landed can say the stored default isn't there.
  const notInstalledId =
    installedState.status === 'ready' && storedLocalId !== null && defaultInstall === undefined
      ? storedLocalId
      : null

  const providerOptions = providerEmbeddingOptions(providers)
  const storedPair: ProviderModelPick | null =
    backend === 'provider' && nonBlank(embeddingProviderId) && nonBlank(embeddingModelId)
      ? { providerId: embeddingProviderId, modelId: embeddingModelId }
      : null
  const committing = providerPick.status === 'probing'
  const shownPick =
    providerPick.status !== 'idle'
      ? providerPick.pick
      : shownBackend === 'provider'
        ? storedPair
        : null

  const runProviderCommit = async (pick: ProviderModelPick) => {
    commitRun.current += 1
    const run = commitRun.current
    setProviderPick({ status: 'probing', pick })
    const next = await providerCommitOutcome(commitProvider, pick)
    if (run === commitRun.current) setProviderPick(next)
  }

  const onProviderPick = (value: string) => {
    const pick = parseProviderModelOptionValue(value)
    if (pick !== null) void runProviderCommit(pick)
  }

  const onLocalPick = async (modelId: string) => {
    setLocalNotice(null)
    setLocalNotice(
      await saveNotice(() => commitLocal(modelId), 'embedder.default_save_failed', { modelId }),
    )
  }

  const onBackendChange = (next: string) => {
    if (next !== 'local' && next !== 'provider') return
    commitRun.current += 1
    setToggle({ stored: backend, shown: next })
    setProviderPick(IDLE_PICK)
    setLocalNotice(null)
    setTestState('idle')
  }

  const onTest = async () => {
    if (shownBackend === 'local') {
      if (defaultInstall === undefined) return
      setTestState('running')
      setTestState(await testLocal(defaultInstall))
      // The recorded outcome reaches every row that shows it only through a fresh listing.
      refreshInstalled()
      return
    }
    if (storedPair === null) return
    const pair = storedPair
    setTestState('running')
    const outcome = await attempt(() => probeProviderEmbeddingDim(pair, ctx, runTest))
    setTestState(
      outcome.ok ? outcome.value : { ok: false, kind: 'init', message: messageOf(outcome.error) },
    )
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
            disabled={testState === 'running' || defaultInstall === undefined}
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
                {/* Select drops a re-pick of its own value, so a failed pick retries here. */}
                <View className="flex-row">
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => void runProviderCommit(providerPick.pick)}
                  >
                    <Text>{t('settings:embedderDefault.retry')}</Text>
                  </Button>
                </View>
              </View>
            ) : null}
            {providerPick.status === 'stale' ? <SaveNotice notice="stale" /> : null}
          </View>
          <TestRow
            disabled={testState === 'running' || committing || storedPair === null}
            onPress={() => void onTest()}
            testState={testState}
          />
        </View>
      )}
    </View>
  )
}

export type { EmbedderDefaultCardProps }
