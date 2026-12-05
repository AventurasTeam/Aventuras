import { useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import {
  ensureProviderEmbeddingDim,
  probeProviderEmbeddingDim,
  setEmbedderDefaults,
} from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  findInstalledModel,
  getCatalogEntry,
  isInstalledModelReady,
  testEmbedder,
  testInstalledModel,
  type EmbedderConfig,
  type EmbedderTestResult,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

type TestResult =
  | { ok: true; dim: number; ms: number }
  | { ok: false; kind: 'init' | 'call'; message: string }

type RunTestFn = (
  config: EmbedderConfig,
  provider?: Parameters<typeof testEmbedder>[1],
) => Promise<TestResult>

type EmbedderDefaultCardProps = {
  /** Switches App Settings to the Embedding models tab (host-owned nav). */
  onManage?: () => void
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Injectable seam for stories/tests — defaults to lib/embedder's testEmbedder. */
  runTest?: RunTestFn
  /** Injectable seam for stories/tests — defaults to lib/embedder's testInstalledModel. */
  testLocal?: (model: InstalledModelInfo) => Promise<EmbedderTestResult>
}

function TestRow({
  disabled,
  onPress,
  testState,
}: {
  disabled: boolean
  onPress: () => void
  testState: 'idle' | 'running' | TestResult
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
          <View className="gap-1">
            <Text size="sm" className="text-danger">
              {t(`settings:embedderDefault.testFailed.${testState.kind}` as const)}
            </Text>
            <Text size="xs" variant="muted">
              {t('embedder:failure.technicalDetail')}
            </Text>
            <Text size="xs" className="font-mono">
              {testState.message}
            </Text>
          </View>
        )
      ) : null}
    </View>
  )
}

export function EmbedderDefaultCard({
  onManage,
  listInstalled,
  runTest = testEmbedder,
  testLocal = testInstalledModel,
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

  const [providerIdDraft, setProviderIdDraft] = useState(embeddingProviderId ?? '')
  const [modelIdDraft, setModelIdDraft] = useState(embeddingModelId ?? '')
  // Local drafts only track the store on backend switch — once the user is
  // editing, the input (not the store) is the visible source of truth until
  // the next persisted write round-trips back through the selectors above.
  useEffect(() => {
    setProviderIdDraft(embeddingProviderId ?? '')
    setModelIdDraft(embeddingModelId ?? '')
  }, [backend, embeddingProviderId, embeddingModelId])

  const [testState, setTestState] = useState<'idle' | 'running' | TestResult>('idle')
  useEffect(() => setTestState('idle'), [backend, embeddingModelId, embeddingProviderId])

  const readyInstalls = useMemo(() => (installed ?? []).filter(isInstalledModelReady), [installed])

  const localOptions = useMemo<SelectOption[]>(
    () =>
      readyInstalls.map((model) => ({
        value: model.id,
        label: getCatalogEntry(model.id)?.displayName ?? model.id,
      })),
    [readyInstalls],
  )

  const storedLocalId =
    embeddingModelId != null && embeddingModelId.trim() !== '' ? embeddingModelId : null
  const defaultInstall = useMemo(() => {
    if (storedLocalId === null) return undefined
    const match = findInstalledModel(readyInstalls, storedLocalId)
    return match !== undefined && isInstalledModelReady(match) ? match : undefined
  }, [readyInstalls, storedLocalId])
  // Only a listing that has landed can say the stored default isn't there.
  const notInstalledId =
    installedState.status === 'ready' && storedLocalId !== null && defaultInstall === undefined
      ? storedLocalId
      : null

  const providerOptions = useMemo<SelectOption[]>(
    () => providers.map((p) => ({ value: p.id, label: p.displayName })),
    [providers],
  )

  const selectedProvider = providers.find((p) => p.id === providerIdDraft)
  const providerModelOptions = useMemo<SelectOption[]>(
    () =>
      (selectedProvider?.cachedModels ?? [])
        .filter((m) => m.capabilities?.embedding === true)
        .map((m) => ({ value: m.id, label: m.id })),
    [selectedProvider],
  )

  const persistLocal = useCallback((modelId: string) => {
    void setEmbedderDefaults(
      { backend: 'local', modelId: modelId === '' ? null : modelId, providerId: null },
      { db, runInTransaction },
    ).catch((e: unknown) => {
      logger.error('embedder.default_save_failed', {
        error: e instanceof Error ? e.message : String(e),
      })
    })
  }, [])

  const persistProvider = useCallback(
    async (providerId: string, modelId: string) => {
      const normalizedModelId = modelId.trim()
      try {
        await setEmbedderDefaults(
          {
            backend: 'provider',
            modelId: normalizedModelId === '' ? null : normalizedModelId,
            providerId: providerId === '' ? null : providerId,
          },
          { db, runInTransaction },
        )
        if (providerId !== '' && normalizedModelId !== '') {
          const result = await ensureProviderEmbeddingDim(
            { providerId, modelId: normalizedModelId },
            { db, runInTransaction },
            runTest,
          )
          if (!result.ok) {
            logger.warn('embedder.default_dim_probe_failed', {
              providerId,
              modelId: normalizedModelId,
              kind: result.kind,
              error: result.message,
            })
          }
        }
      } catch (e: unknown) {
        logger.error('embedder.default_save_failed', {
          error: e instanceof Error ? e.message : String(e),
        })
      }
    },
    [runTest],
  )

  const onBackendChange = (next: string) => {
    if (next !== 'local' && next !== 'provider') return
    if (next === 'local') {
      persistLocal(localOptions[0]?.value ?? '')
    } else {
      const firstProviderId = providerOptions[0]?.value ?? ''
      setProviderIdDraft(firstProviderId)
      setModelIdDraft('')
      void persistProvider(firstProviderId, '')
    }
  }

  const onProviderChange = (nextProviderId: string) => {
    setProviderIdDraft(nextProviderId)
    void persistProvider(nextProviderId, modelIdDraft)
  }

  const onProviderModelPick = (nextModelId: string) => {
    setModelIdDraft(nextModelId)
    void persistProvider(providerIdDraft, nextModelId)
  }

  const onModelIdBlur = () => {
    void persistProvider(providerIdDraft, modelIdDraft)
  }

  const onTest = useCallback(async () => {
    if (backend === 'local') {
      if (defaultInstall === undefined) return
      setTestState('running')
      setTestState(await testLocal(defaultInstall))
      // The recorded outcome reaches every row that shows it only through a fresh listing.
      refreshInstalled()
      return
    }
    setTestState('running')
    try {
      const result = await probeProviderEmbeddingDim(
        { providerId: providerIdDraft, modelId: modelIdDraft },
        { db, runInTransaction },
        runTest,
      )
      setTestState(result)
    } catch (error) {
      setTestState({
        ok: false,
        kind: 'init',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }, [backend, defaultInstall, testLocal, refreshInstalled, runTest, providerIdDraft, modelIdDraft])

  const backendOptions: SelectOption[] = [
    { value: 'local', label: t('settings:embedderDefault.backendLocal') },
    { value: 'provider', label: t('settings:embedderDefault.backendProvider') },
  ]

  return (
    <View className="gap-4">
      <Text className="font-semibold">{t('settings:embedderDefault.heading')}</Text>
      <Text variant="muted" size="sm">
        {t('settings:embedderDefault.intro')}
      </Text>

      <View className="gap-2">
        <Text size="sm" variant="muted">
          {t('settings:embedderDefault.backendLabel')}
        </Text>
        <Select
          options={backendOptions}
          value={backend}
          onValueChange={onBackendChange}
          mode="segment"
          label={t('settings:embedderDefault.backendLabel')}
        />
      </View>

      {backend === 'local' ? (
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
              onValueChange={persistLocal}
              label={t('settings:embedderDefault.localModelLabel')}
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
              {t('settings:embedderDefault.providerLabel')}
            </Text>
            {providerOptions.length > 0 ? (
              <Select
                options={providerOptions}
                value={providerIdDraft}
                onValueChange={onProviderChange}
                label={t('settings:embedderDefault.providerLabel')}
              />
            ) : (
              <Text size="sm" variant="muted">
                {t('settings:embedderDefault.providerEmptyState')}
              </Text>
            )}
          </View>

          {providerModelOptions.length > 0 ? (
            <View className="gap-2">
              <Text size="sm" variant="muted">
                {t('settings:embedderDefault.modelSelectLabel')}
              </Text>
              <Select
                options={providerModelOptions}
                value={modelIdDraft}
                onValueChange={onProviderModelPick}
                placeholder={t('settings:embedderDefault.modelSelectPlaceholder')}
                label={t('settings:embedderDefault.modelSelectLabel')}
              />
            </View>
          ) : null}

          <View className="gap-1">
            <Text size="sm" variant="muted">
              {t('settings:embedderDefault.modelIdLabel')}
            </Text>
            <Input
              value={modelIdDraft}
              onChangeText={setModelIdDraft}
              onBlur={onModelIdBlur}
              onSubmitEditing={onModelIdBlur}
              placeholder={t('settings:embedderDefault.modelIdPlaceholder')}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text size="xs" variant="muted">
              {t('settings:embedderDefault.providerHint')}
            </Text>
          </View>

          <TestRow
            disabled={testState === 'running' || !providerIdDraft || !modelIdDraft}
            onPress={() => void onTest()}
            testState={testState}
          />
        </View>
      )}
    </View>
  )
}

export type { EmbedderDefaultCardProps }
