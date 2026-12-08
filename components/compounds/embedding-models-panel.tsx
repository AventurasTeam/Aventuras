import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import { setEmbedderDefaults } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  EMBEDDER_CATALOG,
  createEmbedderDownloadDriver,
  effectiveExecutionProvider,
  embedderPlatformKey,
  executionProvidersFor,
  findInstalledModel,
  getCatalogEntry,
  isInstalledModelReady,
  modelFilesMissing,
  setLocalModelEp,
  testInstalledModel,
  toDialogCatalogEntry,
  type CatalogModelEntry,
  type EmbedderPlatformKey,
  type EmbedderTestResult,
  type ExecutionProviderName,
  type ModelFilesMissing,
} from '@/lib/embedder'
import { relativeTimeLabel, t } from '@/lib/i18n'
import { appSettingsStore, installedModelsStore } from '@/lib/stores'

import { EmbedderDownloadDialog } from './embedder-download-dialog'
import type { DialogDriver, DialogInit, DialogResolution } from './embedder-download-dialog-machine'
import {
  keepListedFolders,
  keepUnsettledListed,
  type EpChange,
  type EpChanges,
} from './embedding-models-panel-logic'
import { ExecutionProviderSelect } from './execution-provider-select'
import { RemoveLocalModelRowMenu } from './remove-local-model-dialog'

type RunTestFn = (model: InstalledModelInfo) => Promise<EmbedderTestResult>
type CreateDriverFn = (entry: CatalogModelEntry) => DialogDriver
type SetModelEpFn = (
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
) => Promise<void>
type TestState = 'idle' | 'running' | EmbedderTestResult
// An object, so a settle lands only on the run it started.
type TestRun = { status: 'running' } | { status: 'done'; result: EmbedderTestResult }
type LastTest = InstalledModelInfo['lastTest']
type EpChangeOutcome = { ok: true } | { ok: false; message: string }

function setStoredModelEp(
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
): Promise<void> {
  return setLocalModelEp(modelId, ep, source, { test: true })
}

// The catalog's own default is recorded as `catalog`, so the row reads as never overridden.
function epSource(
  model: InstalledModelInfo,
  entry: CatalogModelEntry | undefined,
  key: EmbedderPlatformKey | null,
  ep: ExecutionProviderName,
): 'catalog' | 'user' {
  return model.source === 'catalog' &&
    entry !== undefined &&
    key !== null &&
    entry.default_ep[key] === ep
    ? 'catalog'
    : 'user'
}

async function changeModelEp(
  setModelEp: SetModelEpFn,
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
): Promise<EpChangeOutcome> {
  try {
    await setModelEp(modelId, ep, source)
    return { ok: true }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

function formatModelSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`
  return `${Math.round(bytes / 1_000_000)} MB`
}

function removeRowMenu(model: InstalledModelInfo): ReactNode {
  return <RemoveLocalModelRowMenu model={model} />
}

function keepListed(dirNames: string[], installed: readonly InstalledModelInfo[] | null): string[] {
  const kept = dirNames.filter((dirName) => installed?.some((m) => m.dirName === dirName))
  return kept.length === dirNames.length ? dirNames : kept
}

export type EmbeddingModelsPanelProps = {
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Injectable seam for stories/tests — defaults to lib/embedder's testInstalledModel. */
  runTest?: RunTestFn
  /** Injectable seam for stories/tests — defaults to lib/embedder's createEmbedderDownloadDriver. */
  createDriver?: CreateDriverFn
  /**
   * The row's whole overflow control (`⋯` handle included), beside the trigger; defaults to Remove.
   * Called in render inside the rows' `map`: return an element, call no hooks in it.
   */
  renderRowMenu?: (model: InstalledModelInfo) => ReactNode
  /** Default `embedderPlatformKey()`; stories pass one. */
  platformKey?: EmbedderPlatformKey | null
  /** Injectable seam for stories/tests — defaults to `setLocalModelEp(…, { test: true })`. */
  setModelEp?: (
    modelId: string,
    ep: ExecutionProviderName,
    source: 'catalog' | 'user',
  ) => Promise<void>
}

export function EmbeddingModelsPanel({
  listInstalled,
  runTest = testInstalledModel,
  createDriver = createEmbedderDownloadDriver,
  renderRowMenu = removeRowMenu,
  platformKey = embedderPlatformKey(),
  setModelEp = setStoredModelEp,
}: EmbeddingModelsPanelProps) {
  const { installed, state: installedState, refresh } = useInstalledModels(listInstalled)
  const executionProviders = executionProvidersFor(platformKey)
  const backend = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.embeddingBackend ?? 'local',
  )
  const embeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  // Every row's "last tested" reads one clock, retaken per listing so no result postdates it.
  const [nowMs, setNowMs] = useState(() => Date.now())
  // Pruned when the listing changes, so a folder removed and reinstalled comes back collapsed.
  const [expanded, setExpanded] = useState<string[]>([])
  // By folder, here rather than in the rows: a failed listing unmounts them mid-change or mid-Test.
  const [epChanges, setEpChanges] = useState<EpChanges>({})
  const [testRuns, setTestRuns] = useState<Readonly<Record<string, TestRun>>>({})
  const [listedFor, setListedFor] = useState(installed)
  if (listedFor !== installed) {
    setListedFor(installed)
    setNowMs(Date.now())
    setExpanded((prev) => keepListed(prev, installed))
  }
  // Every landing, an unchanged listing's included; a failed one (no listing) prunes nothing.
  const { landed } = installedModelsStore.useRefreshes()
  const [landedFor, setLandedFor] = useState(landed)
  if (landedFor !== landed) {
    setLandedFor(landed)
    if (installed !== null) {
      setEpChanges((prev) => keepUnsettledListed(prev, installed, landed))
      setTestRuns((prev) => keepListedFolders(prev, installed))
    }
  }

  // A refresh that fails keeps the Get rows on the last ready listing, so an open download
  // dialog isn't unmounted with its row. That listing may be stale, so no new Get starts from
  // it: a Get over a model installed since, then cancelled, would delete the install.
  const [lastReady, setLastReady] = useState(installed)
  if (installed !== null && installed !== lastReady) setLastReady(installed)
  const getListing = installed ?? lastReady

  const notInstalled = useMemo(
    () =>
      getListing == null
        ? []
        : EMBEDDER_CATALOG.models.filter(
            (entry) => findInstalledModel(getListing, entry.id) === undefined,
          ),
    [getListing],
  )

  const setDefault = useCallback((modelId: string) => {
    void setEmbedderDefaults(
      { backend: 'local', modelId, providerId: null },
      { db, runInTransaction },
    ).catch((e: unknown) => {
      logger.error('embedder.default_save_failed', {
        error: e instanceof Error ? e.message : String(e),
      })
    })
  }, [])

  const testModel = async (model: InstalledModelInfo) => {
    const running: TestRun = { status: 'running' }
    setTestRuns((prev) => ({ ...prev, [model.dirName]: running }))
    const result = await runTest(model)
    // Only onto its own run: a listing may have dropped the folder meanwhile.
    setTestRuns((prev) =>
      prev[model.dirName] === running
        ? { ...prev, [model.dirName]: { status: 'done', result } }
        : prev,
    )
    refresh()
  }

  const changeEp = async (model: InstalledModelInfo, ep: ExecutionProviderName) => {
    const testing: EpChange = { status: 'testing', ep }
    setEpChanges((prev) => ({ ...prev, [model.dirName]: testing }))
    const source = epSource(model, getCatalogEntry(model.id), platformKey, ep)
    const outcome = await changeModelEp(setModelEp, model.id, ep, source)
    let settled: EpChange
    if (outcome.ok) {
      refresh()
      // refresh() begins its scan at once: the first scan whose listing can carry the write.
      settled = { status: 'saved', ep, refresh: installedModelsStore.getRefreshes().newest }
    } else {
      logger.warn('embedder.ep_change_failed', { modelId: model.id, ep, error: outcome.message })
      settled = { status: 'refused', message: outcome.message }
    }
    // Only onto its own entry: a listing may have dropped it, or a later change replaced it.
    setEpChanges((prev) =>
      prev[model.dirName] === testing ? { ...prev, [model.dirName]: settled } : prev,
    )
  }

  const onInstalled = useCallback(
    (modelId: string) => {
      refresh()
      // Adopt only into an empty local slot. `embeddingModelId` doubles as the
      // provider arm's model *name*, so adopting under a provider backend would
      // write a catalog id into the field sent to the provider API — turning an
      // honest 'no-model' block into a gate that passes and fails at embed time.
      if (backend === 'local' && embeddingModelId === null) setDefault(modelId)
    },
    [refresh, backend, embeddingModelId, setDefault],
  )

  return (
    <View className="gap-4">
      <Text variant="muted">{t('settings:embedding.intro')}</Text>
      {installedState.status === 'error' ? (
        <View className="gap-2 rounded-md border border-danger bg-bg-raised p-3">
          <Text size="sm" className="text-danger">
            {t('settings:embedding.listFailed', { error: installedState.message })}
          </Text>
          <View className="flex-row">
            <Button variant="secondary" size="sm" onPress={refresh}>
              <Text>{t('settings:embedding.listRetry')}</Text>
            </Button>
          </View>
        </View>
      ) : null}
      {installedState.status === 'loading' ? (
        <Text size="sm" variant="muted">
          {t('settings:embedding.listLoading')}
        </Text>
      ) : null}
      {installed != null && installed.length === 0 ? (
        <Text size="sm" variant="muted">
          {t('settings:embedding.noneInstalled')}
        </Text>
      ) : null}
      {installed != null && installed.length > 0 ? (
        <Accordion type="multiple" value={expanded} onValueChange={setExpanded}>
          {installed.map((model) => (
            <AccordionItem
              key={model.dirName}
              value={model.dirName}
              className="mb-3 rounded-md border border-border bg-bg-raised px-4"
            >
              <InstalledModelRow
                model={model}
                nowMs={nowMs}
                testRun={testRuns[model.dirName]}
                onTest={() => void testModel(model)}
                menu={renderRowMenu(model)}
                platformKey={platformKey}
                executionProviders={executionProviders}
                epChange={epChanges[model.dirName]}
                onEpChange={(ep) => void changeEp(model, ep)}
              />
            </AccordionItem>
          ))}
        </Accordion>
      ) : null}
      {notInstalled.length > 0 ? (
        <View className="gap-3">
          <Text className="font-semibold">{t('settings:embedding.notInstalledHeading')}</Text>
          {notInstalled.map((entry) => (
            <CatalogDownloadRow
              key={entry.id}
              entry={entry}
              createDriver={createDriver}
              onInstalled={onInstalled}
              getDisabled={installed === null}
            />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function damageLine(damage: ModelFilesMissing): string {
  return damage.corruptMeta
    ? t('settings:embedding.damagedInstall')
    : t('settings:embedding.missingFiles', { files: damage.missingFiles.join(', ') })
}

function InstalledModelRow({
  model,
  nowMs,
  testRun,
  onTest,
  menu,
  platformKey,
  executionProviders,
  epChange,
  onEpChange,
}: {
  model: InstalledModelInfo
  nowMs: number
  testRun: TestRun | undefined
  onTest: () => void
  menu: ReactNode
  platformKey: EmbedderPlatformKey | null
  executionProviders: readonly ExecutionProviderName[]
  epChange: EpChange | undefined
  onEpChange: (ep: ExecutionProviderName) => void
}) {
  const testState: TestState =
    testRun === undefined ? 'idle' : testRun.status === 'running' ? 'running' : testRun.result
  const storedEp = effectiveExecutionProvider(
    model.runtimeEp,
    getCatalogEntry(model.id),
    platformKey,
  )
  const ready = isInstalledModelReady(model)
  // Exclusive on the row: a test during a provider change could pass on the old provider.
  const testRunning = testState === 'running'
  const changingEp = epChange?.status === 'testing'
  const catalogName =
    model.source === 'catalog' ? getCatalogEntry(model.id)?.displayName : undefined
  const size = formatModelSize(model.sizeBytes)
  const sourceTag =
    model.source === 'custom-import'
      ? t('settings:embedding.tagCustom')
      : model.source === 'hf-id'
        ? t('settings:embedding.tagHf')
        : null

  return (
    <View testID={`embedding-model-row-${model.id}`}>
      {/* The menu is the trigger's sibling, not its child: the trigger renders a native
          <button> on web, and a control nested inside it is invalid markup. */}
      <View className="flex-row items-center gap-3">
        {/* The trigger's flex participant is the primitive's Header, so flex-1 on the
            trigger never reaches the row; this View owns the row growth. */}
        <View className="min-w-0 flex-1">
          <AccordionTrigger>
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row flex-wrap items-center gap-1.5">
                <Text className="font-semibold">{model.id}</Text>
                {catalogName !== undefined ? (
                  <Text size="sm" variant="muted">
                    {catalogName}
                  </Text>
                ) : null}
                {sourceTag !== null ? <Tag tone="soft">{sourceTag}</Tag> : null}
              </View>
              <View className="flex-row flex-wrap items-center gap-1.5">
                <Text size="xs" variant="muted">
                  {model.dim === null
                    ? size
                    : t('settings:embedding.sizeDim', { size, dim: model.dim })}
                </Text>
                {ready ? <TestStatusGlyph lastTest={model.lastTest} /> : null}
              </View>
              {ready ? null : (
                <Text size="xs" className="text-danger">
                  {`⚠ ${damageLine(modelFilesMissing(model))}`}
                </Text>
              )}
            </View>
          </AccordionTrigger>
        </View>
        {menu}
      </View>
      <AccordionContent className="gap-3">
        <View className="flex-row flex-wrap items-center gap-x-3">
          <Text size="sm" variant="muted">
            {t('settings:embedding.backendLocal')}
          </Text>
          {model.dim === null ? null : (
            <Text size="sm" variant="muted">
              {t('settings:embedding.nativeDim', { dim: model.dim })}
            </Text>
          )}
        </View>
        <Text size="sm" variant="muted">
          {t('settings:embedding.folder', { folder: model.dirName })}
        </Text>
        <LastTestLine lastTest={model.lastTest} nowMs={nowMs} />
        <View className="flex-row flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={!ready || testRunning || changingEp}
            accessibilityLabel={t('settings:embedding.testA11y', {
              model: catalogName ?? model.id,
            })}
            onPress={onTest}
          >
            <Text>
              {testRunning ? t('settings:embedding.testing') : t('settings:embedding.testButton')}
            </Text>
          </Button>
          <TestResultLine testState={testState} />
        </View>
        {executionProviders.length > 1 ? (
          <ExecutionProviderSelect
            testID={`embedding-model-ep-${model.id}`}
            value={epChange === undefined || epChange.status === 'refused' ? storedEp : epChange.ep}
            options={executionProviders}
            disabled={!ready || changingEp || testRunning}
            error={epChange?.status === 'refused' ? epChange.message : null}
            onChange={onEpChange}
          />
        ) : null}
      </AccordionContent>
    </View>
  )
}

function TestStatusGlyph({ lastTest }: { lastTest: LastTest }) {
  if (lastTest == null) {
    return (
      <Text size="xs" variant="muted" role="img" aria-label={t('settings:embedding.statusNever')}>
        —
      </Text>
    )
  }
  return lastTest.ok ? (
    <Text
      size="xs"
      className="text-success"
      role="img"
      aria-label={t('settings:embedding.statusPassed')}
    >
      ✓
    </Text>
  ) : (
    <Text
      size="xs"
      className="text-danger"
      role="img"
      aria-label={t('settings:embedding.statusFailed')}
    >
      ⚠
    </Text>
  )
}

function LastTestLine({ lastTest, nowMs }: { lastTest: LastTest; nowMs: number }) {
  if (lastTest == null) {
    return (
      <Text size="sm" variant="muted">
        {t('settings:embedding.neverTested')}
      </Text>
    )
  }
  return (
    <View className="gap-1">
      <Text size="sm" variant="muted">
        {t('settings:embedding.lastTested', { time: relativeTimeLabel(lastTest.at, nowMs) })}
      </Text>
      <Text size="sm" className={lastTest.ok ? 'text-success' : 'text-danger'}>
        {lastTest.ok ? t('settings:embedding.statusPassed') : t('settings:embedding.statusFailed')}
      </Text>
      {lastTest.ok ? null : (
        <Text size="xs" className="font-mono">
          {lastTest.message}
        </Text>
      )}
    </View>
  )
}

function TestResultLine({ testState }: { testState: TestState }) {
  if (testState === 'idle' || testState === 'running') return null
  if (testState.ok) {
    return (
      <Text size="sm" className="text-success">
        {t('settings:embedding.testOk', { dim: testState.dim, ms: testState.ms })}
      </Text>
    )
  }
  return (
    <View className="gap-1">
      <Text size="sm" className="text-danger">
        {t(`settings:embedding.testFailed.${testState.kind}` as const)}
      </Text>
      <Text size="xs" variant="muted">
        {t('embedder:failure.technicalDetail')}
      </Text>
      <Text size="xs" className="font-mono">
        {testState.message}
      </Text>
    </View>
  )
}

function CatalogDownloadRow({
  entry,
  createDriver,
  onInstalled,
  getDisabled,
}: {
  entry: CatalogModelEntry
  createDriver: CreateDriverFn
  onInstalled: (modelId: string) => void
  getDisabled: boolean
}) {
  const [dialogOpen, setDialogOpen] = useState(false)

  // Stable per entry: a re-allocated `init` cancels an in-flight download in the dialog.
  const dialogInit = useMemo<DialogInit>(
    () => ({ kind: 'catalog', entry: toDialogCatalogEntry(entry) }),
    [entry],
  )
  const driver = useMemo(() => createDriver(entry), [createDriver, entry])

  const onResolve = useCallback(
    (result: DialogResolution) => {
      setDialogOpen(false)
      if (result.kind === 'installed') onInstalled(entry.id)
    },
    [onInstalled, entry.id],
  )

  return (
    <View className="flex-row items-center gap-3 rounded-md border border-border bg-bg-raised px-4 py-3">
      <View className="min-w-0 flex-1 gap-1">
        <Text className="font-semibold">{entry.displayName}</Text>
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text size="xs" variant="muted">
            {t('settings:embedding.sizeDim', {
              size: formatModelSize(entry.size_bytes),
              dim: entry.dim,
            })}
          </Text>
          {entry.tags.map((tag) => (
            <Tag key={tag} tone="soft">
              {tag}
            </Tag>
          ))}
        </View>
        <Text size="sm" variant="muted">
          {entry.shortDescription}
        </Text>
      </View>
      <Button
        size="sm"
        disabled={getDisabled}
        accessibilityLabel={t('settings:embedding.getA11y', { model: entry.displayName })}
        onPress={() => setDialogOpen(true)}
      >
        <Text>{t('settings:embedding.get')}</Text>
      </Button>
      {dialogOpen ? (
        <EmbedderDownloadDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          init={dialogInit}
          driver={driver}
          onResolve={onResolve}
        />
      ) : null}
    </View>
  )
}
