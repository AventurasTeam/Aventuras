import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import { setEmbedderDefaults } from '@/lib/actions'
import {
  db,
  listStoryEmbeddingStatus,
  queryRows,
  runInTransaction,
  type StoryEmbeddingStatusRow,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  EMBEDDER_CATALOG,
  createEmbedderDownloadDriver,
  effectiveExecutionProvider,
  embedderPlatformKey,
  executionProvidersFor,
  findInstallCollision,
  getCatalogEntry,
  isInstalledModelReady,
  modelFilesMissing,
  pickImportFiles as pickPlatformImportFiles,
  releaseImportPick,
  setLocalModelEp,
  testInstalledModel,
  toDialogCatalogEntry,
  type CatalogModelEntry,
  type EmbedderPlatformKey,
  type EmbedderTestResult,
  type ExecutionProviderName,
  type ModelFilesMissing,
} from '@/lib/embedder'
import { kickStoryDrain } from '@/lib/embedder-swap'
import { relativeTimeLabel, t } from '@/lib/i18n'
import {
  appSettingsStore,
  currentStoryStore,
  installedModelRunsStore,
  installedModelsStore,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { CuratedModelPicker } from './curated-model-picker'
import { EmbedderDownloadDialog } from './embedder-download-dialog'
import type {
  DialogDriver,
  DialogInit,
  DialogResolution,
  ImportBundle,
} from './embedder-download-dialog-machine'
import { EmbeddingStatusList } from './embedding-status-list'
import { ExecutionProviderSelect } from './execution-provider-select'
import { ImporterMenu, type ImporterMenuOption } from './importer-menu'
import { RemoveLocalModelRowMenu } from './remove-local-model-dialog'

type RunTestFn = (model: InstalledModelInfo) => Promise<EmbedderTestResult>
type CreateDriverFn = () => DialogDriver
type SetModelEpFn = (
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
) => Promise<void>
type TestState = 'idle' | 'running' | EmbedderTestResult
type LastTest = InstalledModelInfo['lastTest']
type EpChangeOutcome = { ok: true } | { ok: false; message: string }
type PickOutcome = { ok: true; bundle: ImportBundle | null } | { ok: false; message: string }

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

async function pickBundle(pick: () => Promise<ImportBundle | null>): Promise<PickOutcome> {
  try {
    return { ok: true, bundle: await pick() }
  } catch (e) {
    return { ok: false, message: messageOf(e) }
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

const NO_INSTALLS: readonly InstalledModelInfo[] = []

function curatedNotInstalled(listing: readonly InstalledModelInfo[]): CatalogModelEntry[] {
  return EMBEDDER_CATALOG.models.filter(
    (entry) => findInstallCollision(entry.id, listing)?.kind !== 'installed',
  )
}

/** One open of the panel's download dialog. */
type DialogSession = {
  /** Remounts the dialog on every open. */
  key: number
  init: DialogInit
  driver: DialogDriver
}

function pickHandleOf(init: DialogInit): string | null {
  return init.kind === 'import' ? init.bundle.handle : null
}

const readStoryStatus = (): Promise<StoryEmbeddingStatusRow[]> =>
  listStoryEmbeddingStatus(queryRows)

export type EmbeddingModelsPanelProps = {
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Injectable seam for stories/tests — defaults to lib/embedder's testInstalledModel. */
  runTest?: RunTestFn
  /** Injectable seam for stories/tests — defaults to lib/embedder's createEmbedderDownloadDriver. */
  createDriver?: CreateDriverFn
  /** Injectable seam for stories/tests — defaults to lib/embedder's pickImportFiles (the platform's picker). */
  pickImportFiles?: () => Promise<ImportBundle | null>
  /** Injectable seam for stories/tests — defaults to lib/db's listStoryEmbeddingStatus. */
  listStoryStatus?: () => Promise<StoryEmbeddingStatusRow[]>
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
  pickImportFiles = pickPlatformImportFiles,
  listStoryStatus = readStoryStatus,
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
  const [listedFor, setListedFor] = useState(installed)
  if (listedFor !== installed) {
    setListedFor(installed)
    setNowMs(Date.now())
    setExpanded((prev) => keepListed(prev, installed))
  }
  // Every landing, an unchanged listing's included; a failed one (no listing) prunes nothing. At
  // mount too: listings may have landed while App Settings was closed.
  const { newest, landed } = installedModelsStore.useRefreshes()
  useLayoutEffect(() => {
    if (installed !== null) installedModelRunsStore.keepListed(installed, landed)
  }, [installed, landed])

  // Collision checks and the curated list read the listing, so `+ Add model` waits for a loaded one
  // with no refresh out (one after an install may change it). An import's dialog opens after the
  // pick without waiting again: nothing installs or removes during a pick, so a refresh begun then
  // lists the same folders, and the stage refuses a folder that holds meta.json anyway.
  const installReady = installed !== null && newest === landed

  // A failed refresh keeps the last ready listing for an open picker and an open dialog's
  // collision check: stale, but it still names every install it knew.
  const [lastReady, setLastReady] = useState(installed)
  if (installed !== null && installed !== lastReady) setLastReady(installed)
  const listing = installed ?? lastReady ?? NO_INSTALLS

  // Retaken on every landing, not only a changed listing: the removal mark clears with the listing
  // unchanged (a remove's refresh lands after it), and a render-time read would be memoized on the
  // listing alone.
  const [notInstalled, setNotInstalled] = useState(() => curatedNotInstalled(listing))
  useLayoutEffect(() => {
    setNotInstalled(curatedNotInstalled(listing))
  }, [listing, landed])
  // One function for the dialog's life, so a new listing doesn't restart its Hugging Face resolve;
  // it reads the newest listing when called.
  const listingRef = useRef(listing)
  useLayoutEffect(() => {
    listingRef.current = listing
  }, [listing])
  const findCollision = useCallback(
    (id: string) => findInstallCollision(id, listingRef.current),
    [],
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

  // The drain embeds only the open story's rows, so the kick names the story open when it fires.
  // It only warms them: retrieval embeds any row still stale before it reads.
  const kickOpenStoryDrain = useCallback(() => {
    const storyId = currentStoryStore.getCurrentStory()?.storyId
    if (storyId != null) kickStoryDrain(storyId)
  }, [])

  // Held in the runs store: one settling after App Settings closed lands on the reopened row.
  const testModel = async (model: InstalledModelInfo) => {
    const settle = installedModelRunsStore.startTest(model.dirName)
    const result = await runTest(model)
    settle(result)
    refresh()
    if (result.ok) kickOpenStoryDrain()
  }

  const changeEp = async (model: InstalledModelInfo, ep: ExecutionProviderName) => {
    const settle = installedModelRunsStore.startEpChange(model.dirName, ep)
    const source = epSource(model, getCatalogEntry(model.id), platformKey, ep)
    const outcome = await changeModelEp(setModelEp, model.id, ep, source)
    if (outcome.ok) {
      refresh()
      // refresh() begins its scan at once: the first scan whose listing can carry the write.
      settle({ status: 'saved', ep, refresh: installedModelsStore.getRefreshes().newest })
    } else {
      logger.warn('embedder.ep_change_failed', { modelId: model.id, ep, error: outcome.message })
      settle({ status: 'refused', message: outcome.message })
    }
  }

  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const surfaceNavigate = useSurfaceNavigate()
  const focused = useIsRouteFocused()
  const [statusRows, setStatusRows] = useState<readonly StoryEmbeddingStatusRow[] | null>(null)
  const [statusReadFailed, setStatusReadFailed] = useState(false)

  // A new listing means an install, a removal or an EP change landed; a return to App Settings
  // may follow a re-index in the Story Settings pushed over it. Either can change what's listed.
  useEffect(() => {
    if (!focused) return
    let current = true
    void listStoryStatus().then(
      (rows) => {
        if (!current) return
        setStatusRows(rows)
        setStatusReadFailed(false)
      },
      (error: unknown) => {
        if (current) setStatusReadFailed(true)
        logger.warn('embedder.story_status_read_failed', { error: messageOf(error) })
      },
    )
    return () => {
      current = false
    }
  }, [listStoryStatus, installed, focused])

  const openStorySettings = useCallback(
    (storyId: string) => surfaceNavigate(`/story-settings/${storyId}?tab=memory`),
    [surfaceNavigate],
  )

  const onInstalled = useCallback(
    (modelId: string) => {
      refresh()
      // Only into an empty local slot: `embeddingModelId` doubles as the provider arm's model
      // name, so adopting under a provider backend sends a catalog id to the API at embed time.
      if (backend === 'local' && embeddingModelId === null) setDefault(modelId)
      kickOpenStoryDrain()
    },
    [refresh, backend, embeddingModelId, setDefault, kickOpenStoryDrain],
  )

  // Counts opens, so a dialog that resolved remounts with a fresh reducer and resolve-once
  // guard even when the next open replaces it in the same update.
  const sessionCount = useRef(0)
  const [session, setSession] = useState<DialogSession | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)

  const openSession = useCallback(
    (init: DialogInit) => {
      sessionCount.current += 1
      setSession({ key: sessionCount.current, init, driver: createDriver() })
    },
    [createDriver],
  )

  // An import's pick is held until its session ends: closed, replaced, or unmounted with the panel
  // (Android's pick map keeps it until a restart otherwise).
  const openPick = session === null ? null : pickHandleOf(session.init)
  useEffect(() => {
    if (openPick === null) return
    return () => {
      void releaseImportPick(openPick).catch((error: unknown) => {
        logger.warn('embedder.import_pick_release_failed', { error: messageOf(error) })
      })
    }
  }, [openPick])

  // By key: a dialog that closes after its resolution opened the next one leaves that one open.
  const closeSession = useCallback((key: number) => {
    setSession((current) => (current?.key === key ? null : current))
  }, [])

  const startCuratedInstall = useCallback(
    (entry: CatalogModelEntry) => {
      setPickerOpen(false)
      openSession({ kind: 'catalog', entry: toDialogCatalogEntry(entry) })
    },
    [openSession],
  )

  // A `use-curated` waits out a pending refresh, then re-checks against the landed listing;
  // it also waits for focus, since a dialog portals over a Story Settings pushed above the panel.
  const [curatedHandoff, setCuratedHandoff] = useState<string | null>(null)
  const [curatedNotStarted, setCuratedNotStarted] = useState(false)
  if (curatedNotStarted && installReady) setCuratedNotStarted(false)
  const listingFailed = installedState.status === 'error' && newest === landed
  useEffect(() => {
    if (curatedHandoff === null) return
    // Live, not from render: an earlier effect in this commit (useInstalledModels') may begin one.
    const live = installedModelsStore.getRefreshes()
    if (live.newest !== live.landed) return
    if (listingFailed) {
      setCuratedHandoff(null)
      setCuratedNotStarted(true)
      return
    }
    if (!installReady || !focused) return
    setCuratedHandoff(null)
    const entry = getCatalogEntry(curatedHandoff)
    if (entry !== undefined && findInstallCollision(entry.id, listing)?.kind !== 'installed') {
      startCuratedInstall(entry)
    }
  }, [curatedHandoff, listingFailed, installReady, focused, listing, startCuratedInstall])

  const onImport = async () => {
    setPickError(null)
    setPicking(true)
    const outcome = await pickBundle(pickImportFiles)
    setPicking(false)
    if (!outcome.ok) setPickError(outcome.message)
    else if (outcome.bundle !== null) openSession({ kind: 'import', bundle: outcome.bundle })
  }

  const onResolve = (ended: DialogSession, result: DialogResolution) => {
    closeSession(ended.key)
    if (result.kind === 'installed') {
      onInstalled(result.modelId)
    } else if (result.kind === 'error') {
      // A failed commit may have written meta.json before the error reached us: list it.
      refresh()
    } else if (result.kind === 'use-curated') {
      setCuratedHandoff(result.catalogId)
    }
  }

  const addOptions: ImporterMenuOption[] = [
    {
      key: 'curated',
      label: t('settings:embedding.addCurated'),
      onPress: () => setPickerOpen(true),
    },
    {
      key: 'hf-id',
      label: t('settings:embedding.addHfId'),
      onPress: () => openSession({ kind: 'hf-id', input: '' }),
    },
    {
      key: 'import',
      label: t('settings:embedding.addImport'),
      onPress: () => void onImport(),
    },
  ]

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
                onTest={() => void testModel(model)}
                menu={renderRowMenu(model)}
                platformKey={platformKey}
                executionProviders={executionProviders}
                onEpChange={(ep) => void changeEp(model, ep)}
              />
            </AccordionItem>
          ))}
        </Accordion>
      ) : null}
      <View className="flex-row">
        <ImporterMenu
          label={t('settings:embedding.addModel')}
          testID="embedding-add-model"
          variant="secondary"
          size="sm"
          disabled={!installReady || picking}
          options={addOptions}
        />
      </View>
      {pickError === null ? null : (
        <Text size="sm" className="text-danger">
          {t('settings:embedding.pickFailed', { error: pickError })}
        </Text>
      )}
      {curatedNotStarted ? (
        <Text size="sm" className="text-danger">
          {t('settings:embedding.curatedNotStarted')}
        </Text>
      ) : null}
      <EmbeddingStatusList
        rows={statusRows}
        installed={installed}
        installedFailed={installedState.status === 'error'}
        readFailed={statusReadFailed}
        providers={providers}
        onOpenStory={openStorySettings}
      />
      <CuratedModelPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        entries={notInstalled}
        getDisabled={!installReady}
        onGet={startCuratedInstall}
      />
      {session === null ? null : (
        <EmbedderDownloadDialog
          key={session.key}
          open
          onOpenChange={(next) => {
            if (!next) closeSession(session.key)
          }}
          init={session.init}
          driver={session.driver}
          onResolve={(result) => onResolve(session, result)}
          findCollision={findCollision}
          executionProviders={executionProviders}
        />
      )}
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
  onTest,
  menu,
  platformKey,
  executionProviders,
  onEpChange,
}: {
  model: InstalledModelInfo
  nowMs: number
  onTest: () => void
  menu: ReactNode
  platformKey: EmbedderPlatformKey | null
  executionProviders: readonly ExecutionProviderName[]
  onEpChange: (ep: ExecutionProviderName) => void
}) {
  const testRun = installedModelRunsStore.useTestRun(model.dirName)
  const epChange = installedModelRunsStore.useEpChange(model.dirName)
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
