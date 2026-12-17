import { ChevronDown, ChevronRight, X } from 'lucide-react-native'
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type Ref,
  type RefObject,
} from 'react'
import { Platform, Pressable, View, type TextInputKeyPressEvent } from 'react-native'

import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { CapabilityOverrideChange, ProviderEmbeddingDimResult } from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'
import type { MatryoshkaOverrideWrite } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { InputWindowEditor } from './input-window-editor'
import { MatryoshkaEditor } from './matryoshka-editor'
import { ModelRow } from './model-row'
import {
  buildModelSections,
  filterModelRows,
  inlineRows,
  NO_MODEL_FILTER,
  planCustomIdAdd,
  type CustomIdAddPlan,
  type ModelFilter,
  type ModelRowData,
} from './model-sections'
import { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE, ModelVirtualList } from './model-virtual-list'
import type { ModelVirtualListHandle } from './model-virtual-list-types'
import type { RowEditorHandle } from './row-editor'
import { useMountRegistry } from './use-mount-registry'
import { useRowShiftGuard } from './use-row-shift-guard'
import { rowWindow, type WindowSecondaryAction } from './window-chip'
import type { WindowWriteOutcome } from './window-editor'

export type ModelListHandlers = {
  /** `favorite` is the state to write: true adds the id to the favourites, false takes it out. */
  toggleFavorite: (modelId: string, favorite: boolean) => Promise<void>
  changeCapability: (modelId: string, change: CapabilityOverrideChange) => Promise<void>
  saveWindow: (modelId: string, tokens: number) => Promise<WindowWriteOutcome>
  windowSecondary: (modelId: string, action: WindowSecondaryAction) => Promise<WindowWriteOutcome>
  /** Runs the plan's writes in order; resolves whether all landed (a stale store counts). */
  addCustomId: (plan: Extract<CustomIdAddPlan, { ok: true }>) => Promise<boolean>
  removeCustomId: (modelId: string) => Promise<void>
  /**
   * Probes the stored provider and stores the dimension; a failure resolves, and a stale store
   * throws `AppSettingsStaleStoreError` once the dimension landed.
   */
  probeEmbeddingDim: (modelId: string) => Promise<ProviderEmbeddingDimResult>
  writeMatryoshka: (modelId: string, change: MatryoshkaOverrideWrite) => Promise<WindowWriteOutcome>
  writeInputWindow: (modelId: string, tokens: number | null) => Promise<WindowWriteOutcome>
}

export type ModelSectionHandle = {
  expand: () => void
  /**
   * Expands, opens `View all` if needed, resets the filter, and scrolls a windowed list to the row
   * (the caller scrolls the pane); resolves its View once mounted, or null.
   */
  revealRow: (modelId: string) => Promise<View | null>
  openEditor: (modelId: string) => void
  /** Closes the open editor; resolves once every exit under way ends, MOUNT_WAIT_MS at most. */
  closeEditor: () => Promise<void>
  /**
   * Expands and resolves the add control's View, highlighted until `clearHighlight` or input focus.
   */
  highlightAddControl: () => Promise<View | null>
  clearHighlight: () => void
}

export type ModelSectionProps = {
  provider: ProviderInstance
  handlers: ModelListHandlers
  testID?: string
  ref?: Ref<ModelSectionHandle>
} & (
  | { kind: 'text' }
  | {
      kind: 'embedding'
      /** The card's key, endpoint or custom headers are dirty (providerDraftTouchesWire). */
      wireDirty: boolean
    }
)

// lists.md → Threshold: the full list windows its rows only above this.
const VIRTUALIZE_ABOVE = 100
// The longest a reveal waits for its row, a highlight for the add control, or a close for its
// editor to be gone.
const MOUNT_WAIT_MS = 3000
const ADD_CONTROL = 'add-control'
const NO_ROWS: readonly ModelRowData[] = []

type Refusal = Extract<CustomIdAddPlan, { ok: false }>['reason']
type PendingReveal = { request: { modelId: string }; resolve: (view: View | null) => void }

const rowKey = (row: ModelRowData): string => row.id

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

type EditorTracking = { openId: string | null; closing: Promise<void> | null }

/** Adds an editor's exit to the ones under way, each waited for MOUNT_WAIT_MS at most. */
function trackExit(state: EditorTracking, exit: Promise<void>): void {
  const bounded = Promise.race([exit, wait(MOUNT_WAIT_MS)])
  const closing =
    state.closing === null ? bounded : Promise.all([state.closing, bounded]).then(() => {})
  state.closing = closing
  void closing.then(() => {
    if (state.closing === closing) state.closing = null
  })
}

/** Closes the tracked open editor; resolves once every editor exit under way has ended. */
function closeTracked(
  tracking: RefObject<EditorTracking>,
  editorFor: (id: string) => RowEditorHandle | undefined,
): Promise<void> {
  const state = tracking.current
  const id = state.openId
  state.openId = null
  const exit = id === null ? undefined : editorFor(id)?.close()
  if (exit !== undefined) trackExit(state, exit)
  return state.closing ?? Promise.resolve()
}

function refusalLine(refusal: Refusal, modelId: string, typeName: string): string {
  switch (refusal) {
    case 'empty':
      return t('settings:providers.models.sections.addCustom.empty')
    case 'duplicate':
      return t('settings:providers.models.sections.addCustom.duplicate', { model: modelId })
    case 'unavailable':
      return t('settings:providers.models.sections.embeddingUnavailable', { type: typeName })
  }
}

/**
 * One of a provider card's model sections (app-settings.md → Models — split by capability):
 * collapsed to its head; open, the inline rows, `View all` with search and chips above
 * INLINE_SECTION_MAX, and the custom-id add. Every write is the caller's and commits at once.
 */
export function ModelSection(props: ModelSectionProps): ReactElement {
  const { provider, kind, handlers, testID, ref } = props
  const wireDirty = props.kind === 'embedding' && props.wireDirty
  const isPhone = useTier() === 'phone'
  const section = useMemo(() => buildModelSections(provider)[kind], [provider, kind])
  const [expanded, setExpanded] = useState(false)
  const [viewAll, setViewAll] = useState(false)
  const [filter, setFilter] = useState<ModelFilter>(NO_MODEL_FILTER)
  const [highlighted, setHighlighted] = useState(false)
  const [adding, setAdding] = useState(false)
  const [customId, setCustomId] = useState('')
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [busy, setBusy] = useState(false)
  const [reveal, setReveal] = useState<{ modelId: string } | null>(null)
  const addInFlight = useRef(false)
  const listRef = useRef<ModelVirtualListHandle>(null)
  const editors = useRef<EditorTracking>({ openId: null, closing: null })
  const pendingReveal = useRef<PendingReveal | null>(null)
  const { refFor: rowRef, waitFor: waitForRow } = useMountRegistry<View>(MOUNT_WAIT_MS)
  const { refFor: anchorRef, waitFor: waitForAnchor } = useMountRegistry<View>(MOUNT_WAIT_MS)
  const { refFor: editorRef, get: editorFor } = useMountRegistry<RowEditorHandle>(MOUNT_WAIT_MS)

  const typeName = t(`settings:providers.types.${provider.type}`)
  const rows = section.available ? section.rows : NO_ROWS
  const fullOpen = section.available && section.inline === 'favorites' && viewAll
  const shown = !section.available
    ? NO_ROWS
    : fullOpen
      ? filterModelRows(rows, filter)
      : inlineRows(section)
  const virtualized = fullOpen && rows.length > VIRTUALIZE_ABOVE
  const sub = (suffix: string) => (testID === undefined ? undefined : `${testID}-${suffix}`)

  // A row that moves or leaves would strand an editor measured at open: a refresh, a wipe.
  const shownKey = expanded ? shown.map(rowKey).join('\n') : ''
  const seenShownKey = useRef(shownKey)
  useLayoutEffect(() => {
    if (seenShownKey.current === shownKey) return
    seenShownKey.current = shownKey
    void closeTracked(editors, editorFor)
  }, [shownKey, editorFor])
  const rowWrite = useRowShiftGuard(shownKey)

  // Runs after the commit that expanded the section and opened its list, so the list is mounted.
  useEffect(() => {
    const pending = pendingReveal.current
    if (reveal === null || pending === null || pending.request !== reveal) return
    pendingReveal.current = null
    if (!shown.some((row) => row.id === reveal.modelId)) {
      pending.resolve(null)
      return
    }
    if (virtualized) listRef.current?.scrollToKey(reveal.modelId)
    void waitForRow(reveal.modelId).then(pending.resolve)
  }, [reveal, shown, virtualized, waitForRow])

  useImperativeHandle(ref, () => ({
    expand: () => setExpanded(true),
    revealRow: (modelId) =>
      new Promise<View | null>((resolve) => {
        pendingReveal.current?.resolve(null)
        pendingReveal.current = null
        if (!section.available || !section.rows.some((row) => row.id === modelId)) {
          resolve(null)
          return
        }
        const request = { modelId }
        pendingReveal.current = { request, resolve }
        setExpanded(true)
        setFilter(NO_MODEL_FILTER)
        if (!inlineRows(section).some((row) => row.id === modelId)) setViewAll(true)
        setReveal(request)
      }),
    openEditor: (modelId) => editorFor(modelId)?.open(),
    closeEditor: () => closeTracked(editors, editorFor),
    highlightAddControl: () => {
      if (!section.available) return Promise.resolve(null)
      setExpanded(true)
      setHighlighted(true)
      return waitForAnchor(ADD_CONTROL)
    },
    clearHighlight: () => setHighlighted(false),
  }))

  // One editor at a time, on phone and under `holdOpen` too: a second open closes the first.
  // layout.md → Stacking: a Sheet still leaving holds the next, whoever closed it (Save, back).
  const editorOpenChanged = (key: string, open: boolean) => {
    const state = editors.current
    if (open) {
      const previous = state.openId
      if (previous !== null && previous !== key) {
        const exit = editorFor(previous)?.close()
        if (exit !== undefined) trackExit(state, exit)
      }
      state.openId = key
      return
    }
    if (state.openId === key) state.openId = null
    const exit = editorFor(key)?.whenGone()
    if (exit !== undefined) trackExit(state, exit)
  }

  const toggle = () => {
    if (expanded) setHighlighted(false)
    setExpanded(!expanded)
  }

  const collapseViewAll = () => {
    setViewAll(false)
    setFilter(NO_MODEL_FILTER)
  }

  const openAdd = () => {
    setHighlighted(false)
    setAdding(true)
  }

  const cancelAdd = () => {
    setAdding(false)
    setCustomId('')
    setRefusal(null)
  }

  const changeCustomId = (next: string) => {
    setCustomId(next)
    setRefusal(null)
  }

  // A Text add can be two writes; a second submit while they run would plan from the old store.
  const submit = () => {
    if (addInFlight.current) return
    const plan = planCustomIdAdd(provider, kind, customId)
    if (!plan.ok) {
      setRefusal(plan.reason)
      return
    }
    const submitted = customId
    addInFlight.current = true
    setBusy(true)
    void handlers
      .addCustomId(plan)
      .catch(() => false)
      .then((landed) => {
        // Text typed while the writes ran is the user's next id, not the one that landed.
        if (landed) setCustomId((current) => (current === submitted ? '' : current))
      })
      .finally(() => {
        addInFlight.current = false
        setBusy(false)
      })
  }

  // RN-Web blurs after Enter whatever `submitBehavior` says, dropping focus out of the input.
  const submitOnWeb = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
    event.preventDefault?.()
    submit()
  }

  // Two editors on one row: each registers under its own key, so the section tracks which is open.
  const embeddingSlot = (row: ModelRowData): ReactElement => {
    const matryoshkaKey = `${row.id}:matryoshka`
    const windowKey = `${row.id}:window`
    return (
      <>
        <MatryoshkaEditor
          modelId={row.id}
          detected={row.detected}
          override={row.override}
          // Probed, never overridden: detection's figure is the merged one.
          nativeDim={row.detected?.embeddingDim}
          probeDisabledReason={wireDirty ? t('settings:providers.matryoshka.saveFirst') : null}
          onProbe={() => handlers.probeEmbeddingDim(row.id)}
          onWrite={(change) => handlers.writeMatryoshka(row.id, change)}
          editorRef={editorRef(matryoshkaKey)}
          onEditorOpenChange={(open) => editorOpenChanged(matryoshkaKey, open)}
        />
        <InputWindowEditor
          modelId={row.id}
          maxInputTokens={row.override?.maxInputTokens}
          onWrite={(tokens) => handlers.writeInputWindow(row.id, tokens)}
          editorRef={editorRef(windowKey)}
          onEditorOpenChange={(open) => editorOpenChanged(windowKey, open)}
        />
      </>
    )
  }

  const renderRow = (row: ModelRowData) => {
    const shared = {
      row,
      onToggleFavorite: () => rowWrite(() => handlers.toggleFavorite(row.id, !row.favorite)),
      onRemove: row.custom ? () => rowWrite(() => handlers.removeCustomId(row.id)) : undefined,
    }
    return (
      <View key={row.id} ref={rowRef(row.id)}>
        {kind === 'text' ? (
          <ModelRow
            {...shared}
            section="text"
            rowWindow={rowWindow(provider, row.id)}
            onBadgeChange={(change) => rowWrite(() => handlers.changeCapability(row.id, change))}
            onSaveWindow={(tokens) => handlers.saveWindow(row.id, tokens)}
            onWindowSecondary={(action) => handlers.windowSecondary(row.id, action)}
            editorRef={editorRef(row.id)}
            onEditorOpenChange={(open) => editorOpenChanged(row.id, open)}
          />
        ) : (
          <ModelRow {...shared} section="embedding" embeddingSlot={embeddingSlot(row)} />
        )}
      </View>
    )
  }

  const name = t(
    kind === 'text'
      ? 'settings:providers.models.sections.text'
      : 'settings:providers.models.sections.embedding',
  )
  const count = section.available
    ? t('settings:providers.models.sections.count', { count: rows.length })
    : t('settings:providers.models.sections.none')
  const headLabel = t('settings:providers.models.sections.headLabel', { name, count })

  // Only called open: a closed section creates no rows and caches no row refs.
  const renderBody = (): ReactElement => {
    if (!section.available) {
      return (
        <Text size="sm" variant="muted" className="px-1 py-2 italic">
          {t('settings:providers.models.sections.embeddingUnavailable', { type: typeName })}
        </Text>
      )
    }

    // One key in both bodies: by position it would remount, and its input would take focus again.
    const addBlock = (
      <View
        key={ADD_CONTROL}
        ref={anchorRef(ADD_CONTROL)}
        testID={sub('add')}
        className={cn(
          'gap-1 rounded-md border p-1',
          highlighted ? 'border-accent bg-tint-press' : 'border-transparent',
        )}
        {...(Platform.OS === 'web' && highlighted
          ? ({ dataSet: { highlighted: 'true' } } as object)
          : null)}
      >
        {adding ? (
          <>
            {/* Android clips the `×`'s hitSlop to this row: the phone floor keeps it at 44. */}
            <View className={cn('flex-row items-center gap-2', isPhone && 'min-h-touch')}>
              <View className="min-w-0 flex-1">
                <Input
                  value={customId}
                  onChangeText={changeCustomId}
                  aria-label={t('settings:providers.models.sections.addCustom.inputLabel')}
                  placeholder={t('settings:providers.models.sections.addCustom.inputPlaceholder')}
                  autoFocus
                  autoCapitalize="none"
                  autoCorrect={false}
                  onFocus={() => setHighlighted(false)}
                  onSubmitEditing={submit}
                  onKeyPress={submitOnWeb}
                  submitBehavior="submit"
                  returnKeyType="done"
                  aria-invalid={refusal !== null}
                  // font-mono's stack reaches an Android TextInput as an array and crashes it.
                  className="web:font-mono"
                />
              </View>
              <Button variant="secondary" size="sm" loading={busy} onPress={submit}>
                <Text>{t('settings:providers.models.sections.addCustom.submit')}</Text>
              </Button>
              {/* hit-slop.ts: past the gap-2, so its 10 px side slop stops short of `Add`. */}
              <IconAction
                icon={X}
                size="sm"
                className="ml-1.5"
                label={t('settings:providers.models.sections.addCustom.cancel')}
                onPress={cancelAdd}
              />
            </View>
            {/* Mounted with the input, so a screen reader announces a refusal when it appears. */}
            <View role="status" aria-live="polite" collapsable={false}>
              {refusal !== null ? (
                <Text size="xs" className="text-danger">
                  {refusalLine(refusal, customId.trim(), typeName)}
                </Text>
              ) : null}
            </View>
          </>
        ) : (
          <Button variant="ghost" size="sm" className="self-start" onPress={openAdd}>
            <Text>{t('settings:providers.models.sections.addCustom.open')}</Text>
          </Button>
        )}
      </View>
    )

    if (!fullOpen) {
      return (
        <View className="gap-2">
          {rows.length === 0 ? (
            <Text size="xs" variant="muted">
              {t('settings:providers.models.sections.empty')}
            </Text>
          ) : shown.length > 0 ? (
            <View>{shown.map(renderRow)}</View>
          ) : null}
          {section.inline === 'favorites' ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onPress={() => setViewAll(true)}
            >
              <Text>{t('settings:providers.models.sections.viewAll', { count: rows.length })}</Text>
            </Button>
          ) : null}
          {addBlock}
        </View>
      )
    }

    const list =
      shown.length === 0 ? (
        <Text size="sm" variant="muted">
          {t('settings:providers.models.sections.noResults')}
        </Text>
      ) : virtualized ? (
        <ModelVirtualList
          ref={listRef}
          items={shown}
          keyOf={rowKey}
          renderItem={renderRow}
          maxHeight={MODEL_LIST_HEIGHT}
          estimatedRowHeight={MODEL_ROW_ESTIMATE}
          onUserScroll={() => void closeTracked(editors, editorFor)}
          testID={sub('list')}
        />
      ) : (
        <View>{shown.map(renderRow)}</View>
      )

    return (
      <View testID={sub('all')} className="gap-2 rounded-md border border-border p-2">
        <Input
          size="sm"
          value={filter.query}
          onChangeText={(query) => setFilter({ ...filter, query })}
          aria-label={t('settings:providers.models.sections.searchLabel')}
          placeholder={t('settings:providers.models.sections.searchPlaceholder')}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View className="flex-row flex-wrap gap-2">
          {kind === 'text' ? (
            <>
              <Chip
                selected={filter.reasoning}
                onPress={() => setFilter({ ...filter, reasoning: !filter.reasoning })}
              >
                {t('settings:providers.models.sections.chips.reasoning')}
              </Chip>
              <Chip
                selected={filter.structuredOutput}
                onPress={() => setFilter({ ...filter, structuredOutput: !filter.structuredOutput })}
              >
                {t('settings:providers.models.sections.chips.structured')}
              </Chip>
            </>
          ) : null}
          <Chip
            selected={filter.favoritesOnly}
            onPress={() => setFilter({ ...filter, favoritesOnly: !filter.favoritesOnly })}
          >
            {t('settings:providers.models.sections.chips.favoritesOnly')}
          </Chip>
        </View>
        {list}
        {addBlock}
        <View className="flex-row items-center justify-between gap-2">
          <Text size="xs" variant="muted">
            {t('settings:providers.models.sections.showing', {
              shown: shown.length,
              total: rows.length,
            })}
          </Text>
          <Button variant="ghost" size="sm" onPress={collapseViewAll}>
            <Text>{t('settings:providers.models.sections.collapse')}</Text>
          </Button>
        </View>
      </View>
    )
  }

  return (
    <View testID={testID} className="gap-1">
      <Pressable
        testID={sub('head')}
        accessibilityRole="button"
        aria-label={headLabel}
        aria-expanded={expanded}
        onPress={toggle}
        className={cn(
          'flex-row items-center gap-2 rounded-md px-1',
          isPhone ? 'min-h-touch' : 'min-h-control-sm',
          Platform.select({
            web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
          }),
        )}
      >
        <Icon as={expanded ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" className="font-medium">
          {headLabel}
        </Text>
      </Pressable>
      {expanded ? renderBody() : null}
    </View>
  )
}
