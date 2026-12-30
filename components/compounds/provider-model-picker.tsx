import {
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Cog,
  RefreshCw,
  Star,
  TriangleAlert,
} from 'lucide-react-native'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
  type RefObject,
} from 'react'
import { Keyboard, Platform, Pressable, View } from 'react-native'

import { Button } from '@/components/ui/button'
import { focusOnWeb } from '@/components/ui/focus-hand-off'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { Input } from '@/components/ui/input'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { ContextScrollView } from '@/components/ui/scroll-component'
import {
  SearchableOverlayList,
  type Row,
  type ScrollRequest,
  type Section,
  type TriggerProps,
} from '@/components/ui/searchable-overlay-list'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { searchTerm } from '@/lib/keyword-terms'
import { messageOf } from '@/lib/thrown'
import { cn } from '@/lib/utils'

import { initialScrollRowIdOf, pickerRowId } from './provider-model-picker-scroll'

type ModelRef = { providerId: string; modelId: string }

type Capabilities = {
  reasoning?: boolean
  structured?: boolean
}

type ModelEntry = {
  id: string
  capabilities?: Capabilities
  /** false: kept for the trigger, listed nowhere (R26). Absent: offered. */
  offered?: false
}

type ProviderSource = {
  id: string
  name: string
  models: ModelEntry[]
  /** false: no catalog fetch stored a list, so nothing reads as missing from it (R25). */
  hasFetchedList: boolean
  /** Favourite ids the catalog dropped, whose override says embedding: skipped (R26). */
  notOfferedIds?: string[]
}

type ProviderModelPickerProps = {
  value: ModelRef | null
  onChange: (next: ModelRef) => void
  placeholder?: string

  providers: ProviderSource[]
  favorites: ModelRef[]
  onFavoriteToggle: (ref: ModelRef) => void

  onAddCustom: (ref: ModelRef) => void
  /** Shows a section's `↻`; the picker re-anchors to that section's top once it settles. */
  onRefreshProvider?: (providerId: string) => Promise<void>

  // i18n-sourced map: localized keyword → capability flag. Picker matches typed
  // search against keys exactly (whole-token only — typing 'r' doesn't match
  // every reasoning model).
  capabilityKeywords?: Record<string, keyof Capabilities>

  disabled?: boolean
  disabledReason?: string
  'aria-invalid'?: boolean | 'true' | 'false'

  className?: string
}

type PickerRowData = {
  modelRef: ModelRef
  providerName: string
  capabilities?: Capabilities
  isFavorite: boolean
  source: 'favorite' | 'provider'
  // True when the row references a favorite whose modelId is no longer in the
  // provider's catalog. Renders with warning chrome; still commits on click.
  brokenFavorite?: boolean
}

const DEFAULT_CAPABILITY_KEYWORDS: Record<string, keyof Capabilities> = {
  reasoning: 'reasoning',
  structured: 'structured',
}

// Match query against the row text + capability-keyword whole-token contract.
// `providerName` is included so typing "anth" collapses to Anthropic-namespaced rows.
function matchesQuery(
  modelId: string,
  providerName: string,
  capabilities: Capabilities | undefined,
  query: string,
  capabilityKeywords: Record<string, keyof Capabilities>,
): boolean {
  if (!query) return true
  const trimmed = query.trim()
  if (!trimmed) return true
  const lc = trimmed.toLowerCase()
  // Capability keyword whole-token: typed value equals a known keyword exactly.
  const capabilityFlag = capabilityKeywords[lc]
  if (capabilityFlag != null) {
    return capabilities?.[capabilityFlag] === true
  }
  if (modelId.toLowerCase().includes(lc)) return true
  if (searchTerm(providerName).includes(searchTerm(trimmed))) return true
  return false
}

// Canon's `⚙` is lucide Cog: the wrench glyph means tool calling on App Settings' badges.
function CapabilityIcons({ capabilities }: { capabilities?: Capabilities }) {
  return (
    <View className="w-12 flex-row items-center justify-end gap-1">
      {capabilities?.reasoning ? (
        <View
          role="img"
          aria-label={t('modelPicker.capability.reasoning')}
          testID="model-picker-capability-reasoning"
        >
          <Icon as={Brain} size="sm" className="text-fg-muted" />
        </View>
      ) : null}
      {capabilities?.structured ? (
        <View
          role="img"
          aria-label={t('modelPicker.capability.structuredOutput')}
          testID="model-picker-capability-structured"
        >
          <Icon as={Cog} size="sm" className="text-fg-muted" />
        </View>
      ) : null}
    </View>
  )
}

type FavoriteToggleProps = {
  isFavorite: boolean
  onToggle: () => void
}

function FavoriteToggle({ isFavorite, onToggle }: FavoriteToggleProps) {
  return (
    <Pressable
      accessibilityRole="button"
      aria-label={isFavorite ? t('modelPicker.favoriteRemove') : t('modelPicker.favoriteAdd')}
      onPress={(e) => {
        // Don't activate the row when the user toggles the favorite — favorite
        // toggle and row body are two distinct gestures (per spec).
        e.stopPropagation?.()
        onToggle()
      }}
      hitSlop={6}
      className="p-1 active:opacity-70"
    >
      <Icon
        as={Star}
        size="sm"
        className={isFavorite ? 'fill-warning text-warning' : 'text-fg-muted'}
      />
    </Pressable>
  )
}

type PickerRowProps = {
  row: Row<PickerRowData>
  onFavoriteToggle: (ref: ModelRef) => void
}

function PickerRow({ row, onFavoriteToggle }: PickerRowProps) {
  const { modelRef, providerName, capabilities, isFavorite, source, brokenFavorite } = row.data
  return (
    // Not `w-full`: a View doesn't shrink, so the list's check on a selected row would stand past
    // the row's edge.
    <View className="min-w-0 flex-1 flex-row items-center gap-2">
      <FavoriteToggle isFavorite={isFavorite} onToggle={() => onFavoriteToggle(modelRef)} />
      {brokenFavorite ? (
        <View testID="model-picker-broken-favorite">
          <Icon as={TriangleAlert} size="sm" className="text-warning" />
        </View>
      ) : null}
      <View className="min-w-0 flex-1 flex-col">
        {brokenFavorite ? (
          <Tag tone="warning" className="min-w-0 max-w-full self-start">
            <Text size="xs" numberOfLines={1}>{`⚠ ${modelRef.modelId}`}</Text>
          </Tag>
        ) : (
          <Text size="sm" className="text-fg-primary" numberOfLines={1}>
            {modelRef.modelId}
          </Text>
        )}
      </View>
      {source === 'favorite' ? (
        <Tag className="min-w-0 max-w-[40%]">
          <Text size="xs" className="shrink" numberOfLines={1}>
            {providerName}
          </Text>
        </Tag>
      ) : null}
      <CapabilityIcons capabilities={capabilities} />
    </View>
  )
}

type PickerTriggerProps = TriggerProps & {
  value: ModelRef | null
  placeholder: string
  selectedCapabilities?: Capabilities
  brokenState: 'provider-missing' | 'model-not-in-catalog' | null
  disabled?: boolean
  disabledReason?: string
  ariaInvalid?: boolean | 'true' | 'false'
}

function PickerTrigger({
  ref,
  onPress,
  'aria-haspopup': ariaHaspopup,
  'aria-expanded': ariaExpanded,
  'aria-controls': ariaControls,
  value,
  placeholder,
  selectedCapabilities,
  brokenState,
  disabled,
  disabledReason,
  ariaInvalid,
}: PickerTriggerProps) {
  const reason = disabled ? disabledReason : undefined
  return (
    // RN-Web's Pressable drops `title`, so the reason's tooltip wraps it.
    <ReasonTooltip reason={reason}>
      <Pressable
        ref={ref as Ref<View>}
        onPress={onPress}
        disabled={disabled}
        accessibilityHint={reason}
        accessibilityRole="button"
        aria-haspopup={ariaHaspopup}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
        aria-label={
          value ? t('modelPicker.selectedModel', { modelId: value.modelId }) : placeholder
        }
        className={cn(
          'h-control-md flex-row items-center justify-between gap-2 rounded-md border border-border bg-bg-base px-3',
          disabled && 'opacity-50',
          ariaInvalid && 'border-danger',
          brokenState && 'border-warning',
        )}
      >
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          {brokenState === 'provider-missing' ? (
            <Tag tone="warning">
              <Text size="xs">⚠ {t('modelPicker.providerMissing')}</Text>
            </Tag>
          ) : brokenState === 'model-not-in-catalog' && value ? (
            <Tag tone="warning">
              <Text size="xs">⚠ {value.modelId}</Text>
            </Tag>
          ) : (
            <Text
              size="sm"
              className={cn(value ? 'text-fg-primary' : 'text-fg-muted')}
              numberOfLines={1}
            >
              {value ? value.modelId : placeholder}
            </Text>
          )}
        </View>
        <CapabilityIcons capabilities={selectedCapabilities} />
        <Icon as={ChevronDown} size="sm" className="text-fg-muted" />
      </Pressable>
    </ReasonTooltip>
  )
}

type ComposerProps = {
  providers: ProviderSource[]
  query: string
  defaultProviderId: string | undefined
  onCommit: (ref: ModelRef) => void
}

/**
 * Web: Escape cancels the open composer and leaves the picker open. Heard on the window's way down,
 * as the picker's Popover hears it ahead of the field and closes on one that nothing has marked.
 */
function useEscapeCancels(form: RefObject<View | null>, cancel: () => void, open: boolean) {
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target as Node
      const element = form.current as unknown as HTMLElement | null
      // <body> has the focus right after the press that opened the form took its button away.
      if (target !== document.body && element?.contains(target) !== true) return
      event.preventDefault()
      cancel()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [form, cancel, open])
}

function CustomAddComposer({ providers, query, defaultProviderId, onCommit }: ComposerProps) {
  const [expanded, setExpanded] = useState(false)
  const [modelIdInput, setModelIdInput] = useState('')
  const [providerId, setProviderId] = useState<string>(defaultProviderId ?? providers[0]?.id ?? '')

  const open = useCallback(() => {
    setExpanded(true)
    setModelIdInput((prev) => (prev.length > 0 ? prev : query))
    setProviderId((prev) => prev || defaultProviderId || providers[0]?.id || '')
  }, [defaultProviderId, providers, query])

  const cancel = useCallback(() => {
    setExpanded(false)
    setModelIdInput('')
  }, [])

  const formRef = useRef<View>(null)
  const openerRef = useRef<View>(null)
  const isEscapedRef = useRef(false)
  const cancelByEscape = useCallback(() => {
    isEscapedRef.current = true
    cancel()
  }, [cancel])
  useEscapeCancels(formRef, cancelByEscape, expanded)
  // The field that had the focus goes with the form.
  useLayoutEffect(() => {
    if (expanded || !isEscapedRef.current) return
    isEscapedRef.current = false
    focusOnWeb(openerRef.current)
  }, [expanded])

  const trimmedModelId = modelIdInput.trim()
  const isValid = trimmedModelId.length > 0 && providerId.length > 0

  const handleAdd = useCallback(() => {
    if (!isValid) return
    onCommit({ providerId, modelId: trimmedModelId })
    setExpanded(false)
    setModelIdInput('')
  }, [isValid, onCommit, providerId, trimmedModelId])

  if (!expanded) {
    return (
      <Button ref={openerRef} variant="ghost" onPress={open}>
        <Text>{t('modelPicker.addCustomExpand')}</Text>
      </Button>
    )
  }
  return (
    <View ref={formRef} className="flex-col gap-2">
      <Text size="sm" className="font-medium">
        {t('modelPicker.addCustomTitle')}
      </Text>
      <Input
        value={modelIdInput}
        onChangeText={setModelIdInput}
        placeholder={t('modelPicker.modelIdPlaceholder')}
        autoCorrect={false}
        autoCapitalize="none"
        onSubmitEditing={handleAdd}
      />
      <View className="flex-row items-center gap-2">
        <Text size="xs" variant="muted">
          {t('modelPicker.underLabel')}
        </Text>
        <View className="flex-1">
          <ProviderInlinePicker providers={providers} value={providerId} onChange={setProviderId} />
        </View>
      </View>
      <View className="flex-row justify-end gap-2">
        <Button variant="ghost" size="sm" onPress={cancel}>
          <Text>{t('cancel')}</Text>
        </Button>
        <Button size="sm" disabled={!isValid} onPress={handleAdd}>
          <Text>{t('modelPicker.add')}</Text>
        </Button>
      </View>
    </View>
  )
}

type ProviderInlinePickerProps = {
  providers: ProviderSource[]
  value: string
  onChange: (id: string) => void
}

const INLINE_PANEL_MAX_HEIGHT = 180
const INLINE_PANEL_CLASS = 'mt-1 overflow-hidden rounded-md border border-border bg-bg-overlay'

function ProviderInlinePicker({ providers, value, onChange }: ProviderInlinePickerProps) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const selected = providers.find((p) => p.id === value)
  // A phone has no room for the keyboard and this list together: each sends the other away.
  useEffect(() => {
    if (!open || Platform.OS === 'web') return undefined
    const sub = Keyboard.addListener('keyboardDidShow', () => setOpen(false))
    return () => sub.remove()
  }, [open])
  const options = (
    <ContextScrollView keyboardShouldPersistTaps="handled">
      {providers.map((p) => {
        const isSelected = p.id === value
        return (
          <Pressable
            key={p.id}
            role="option"
            aria-selected={isSelected}
            onPress={() => {
              onChange(p.id)
              setOpen(false)
            }}
            className="relative w-full flex-row items-center py-row-y-md pl-row-x-md pr-10 active:bg-tint-press"
          >
            <Text size="sm" className="flex-1 text-fg-primary" numberOfLines={1}>
              {p.name}
            </Text>
            {isSelected ? (
              <View className="absolute right-3 flex size-5 items-center justify-center">
                <Icon as={Check} size="md" className="shrink-0 text-fg-primary" />
              </View>
            ) : null}
          </Pressable>
        )
      })}
    </ContextScrollView>
  )
  return (
    <View className="flex-col">
      <Pressable
        accessibilityRole="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onPress={() => {
          if (!open && Platform.OS !== 'web') Keyboard.dismiss()
          setOpen(!open)
        }}
        className="h-control-md flex-row items-center justify-between gap-2 rounded-md border border-border bg-bg-base px-3"
      >
        <Text size="sm" className="text-fg-primary" numberOfLines={1}>
          {selected?.name ?? t('modelPicker.providerPlaceholder')}
        </Text>
        <Icon as={open ? ChevronUp : ChevronDown} size="sm" className="text-fg-muted" />
      </Pressable>
      {open ? (
        Platform.OS === 'web' ? (
          // RN's role type has no listbox, so web's owner of the options is a plain element.
          <div
            id={listId}
            role="listbox"
            aria-label={t('modelPicker.providerListLabel')}
            className={cn('flex flex-col', INLINE_PANEL_CLASS)}
            style={inlinePanelStyle}
          >
            {options}
          </div>
        ) : (
          <View className={INLINE_PANEL_CLASS} style={inlinePanelStyle}>
            {options}
          </View>
        )
      ) : null}
    </View>
  )
}

const inlinePanelStyle = { maxHeight: INLINE_PANEL_MAX_HEIGHT } as const

type RefreshTracker = {
  has: (providerId: string) => boolean
  add: (providerId: string) => void
  remove: (providerId: string) => void
  subscribe: (listener: () => void) => () => void
}

// Busy state stays out of `sections`, so a refresh's busy flips re-render its `↻` alone, not the
// whole list.
function createRefreshTracker(): RefreshTracker {
  const inFlight = new Set<string>()
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  return {
    has: (providerId) => inFlight.has(providerId),
    add: (providerId) => {
      inFlight.add(providerId)
      notify()
    },
    remove: (providerId) => {
      inFlight.delete(providerId)
      notify()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

type SectionRefresh = {
  providerId: string
  label: string
  tracker: RefreshTracker
  onRefresh: (providerId: string) => void
}

function SectionRefreshButton({ providerId, label, tracker, onRefresh }: SectionRefresh) {
  const busy = useSyncExternalStore(tracker.subscribe, () => tracker.has(providerId))
  return (
    <IconAction
      icon={RefreshCw}
      label={label}
      size="sm"
      // Busy, not disabled: a button disabled under focus drops web focus to <body>. Always a
      // boolean: Android keeps reading a stale "busy" once the key is dropped.
      aria-busy={busy}
      className={busy ? 'opacity-50' : undefined}
      onPress={() => onRefresh(providerId)}
    />
  )
}

type ProviderSectionHeaderProps = {
  label: string
  refresh?: SectionRefresh
  /** The muted line under a provider with nothing to list. */
  emptyNote?: string
}

function ProviderSectionHeader({ label, refresh, emptyNote }: ProviderSectionHeaderProps) {
  // One tree with or without the note, so a refresh that lands rows keeps the pressed `↻` mounted.
  return (
    <View>
      <View className="flex-row items-center gap-2">
        <Text
          variant="muted"
          size="xs"
          numberOfLines={1}
          // The section's group carries the label as its name on web; read once.
          aria-hidden={Platform.OS === 'web' ? true : undefined}
          className="min-w-0 flex-1 uppercase tracking-wide"
        >
          {label}
        </Text>
        {refresh ? <SectionRefreshButton {...refresh} /> : null}
      </View>
      {emptyNote === undefined ? null : (
        <Text size="xs" variant="muted" className="pb-1">
          {emptyNote}
        </Text>
      )}
    </View>
  )
}

/** The list's open state: a run that starts while it is open closes it, and it stays shut. */
function useShutWhileDisabled(disabled: boolean | undefined) {
  const [open, setOpen] = useState(false)
  const [forcedCloses, setForcedCloses] = useState(0)
  const wrapperRef = useRef<View>(null)

  if (disabled === true && open) {
    setOpen(false)
    setForcedCloses((count) => count + 1)
  }

  // The trigger is disabled as the list closes, so Radix's return to it would leave focus on
  // <body>; the wrapper takes it first, ahead of the substrate's effect that closes the popover.
  useLayoutEffect(() => {
    if (forcedCloses === 0 || Platform.OS !== 'web') return
    const wrapper = wrapperRef.current as unknown as HTMLElement | null
    wrapper?.focus()
  }, [forcedCloses])

  const changeOpen = useCallback(
    (next: boolean) => {
      if (next && disabled === true) return
      setOpen(next)
    },
    [disabled],
  )

  return { open, changeOpen, wrapperRef }
}

function useSectionRefresh(onRefreshProvider: ProviderModelPickerProps['onRefreshProvider']) {
  const [refreshTracker] = useState(createRefreshTracker)
  // Read at press time, so a host passing a fresh callback each render doesn't rebuild `sections`.
  const onRefreshRef = useRef(onRefreshProvider)
  useEffect(() => {
    onRefreshRef.current = onRefreshProvider
  })
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | undefined>(undefined)

  const refreshSection = useCallback(
    (providerId: string) => {
      const refresh = onRefreshRef.current
      if (refresh === undefined || refreshTracker.has(providerId)) return
      refreshTracker.add(providerId)
      // The request names the section only: the substrate finds it among the sections rendered
      // once the refreshed list has landed. A rejection the host let through is logged, not thrown.
      void Promise.resolve()
        .then(() => refresh(providerId))
        .catch((error: unknown) => {
          logger.warn('app.model_picker_refresh_rejected', {
            providerId,
            error: redactSecretsInText(messageOf(error)),
          })
        })
        .finally(() => {
          refreshTracker.remove(providerId)
          setScrollRequest((prev) => ({ sectionId: providerId, key: (prev?.key ?? 0) + 1 }))
        })
    },
    [refreshTracker],
  )

  return {
    canRefresh: onRefreshProvider !== undefined,
    refreshTracker,
    refreshSection,
    scrollRequest,
  }
}

function ProviderModelPicker({
  value,
  onChange,
  placeholder = t('modelPicker.placeholder'),
  providers,
  favorites,
  onFavoriteToggle,
  onAddCustom,
  onRefreshProvider,
  capabilityKeywords = DEFAULT_CAPABILITY_KEYWORDS,
  disabled,
  disabledReason,
  'aria-invalid': ariaInvalid,
  className,
}: ProviderModelPickerProps) {
  const [query, setQuery] = useState('')
  const { open, changeOpen, wrapperRef } = useShutWhileDisabled(disabled)
  const { canRefresh, refreshTracker, refreshSection, scrollRequest } =
    useSectionRefresh(onRefreshProvider)

  const favoritesByKey = useMemo(
    () => new Set(favorites.map((f) => pickerRowId('provider', f))),
    [favorites],
  )

  // Reads every entry, offered or not: a value on a listed, unoffered model (R26) shows plain.
  const brokenState = useMemo<'provider-missing' | 'model-not-in-catalog' | null>(() => {
    if (!value) return null
    const provider = providers.find((p) => p.id === value.providerId)
    if (!provider) return 'provider-missing'
    if (!provider.hasFetchedList) return null
    if (!provider.models.some((m) => m.id === value.modelId)) return 'model-not-in-catalog'
    return null
  }, [value, providers])

  const selectedCapabilities = useMemo<Capabilities | undefined>(() => {
    if (!value || brokenState) return undefined
    const provider = providers.find((p) => p.id === value.providerId)
    return provider?.models.find((m) => m.id === value.modelId)?.capabilities
  }, [value, providers, brokenState])

  // The same model can surface in both the Favorites strip and its provider section;
  // listing both row ids tints both mirrors of the selection (per wireframe).
  const selectedRowIds = useMemo<string[] | undefined>(() => {
    if (!value) return undefined
    return [pickerRowId('favorite', value), pickerRowId('provider', value)]
  }, [value])

  const initialScrollRowId = useMemo(
    () => initialScrollRowIdOf(value, providers),
    [value, providers],
  )

  // Build the substrate's sections from providers + favorites, post-filter.
  const sections = useMemo<Section<PickerRowData>[]>(() => {
    const out: Section<PickerRowData>[] = []

    // Favorites cross-provider strip — only when there's at least one favorite.
    if (favorites.length > 0) {
      const favoriteRows = favorites
        .map((favRef): Row<PickerRowData> | null => {
          const provider = providers.find((p) => p.id === favRef.providerId)
          const providerName = provider?.name ?? favRef.providerId
          const modelEntry = provider?.models.find((m) => m.id === favRef.modelId)
          // Skipped, not drawn broken: an embedding model is never offered for a generation slot,
          // listed or dropped.
          if (modelEntry?.offered === false || provider?.notOfferedIds?.includes(favRef.modelId)) {
            return null
          }
          const brokenFavorite = provider != null && provider.hasFetchedList && modelEntry == null
          if (
            !matchesQuery(
              favRef.modelId,
              providerName,
              modelEntry?.capabilities,
              query,
              capabilityKeywords,
            )
          ) {
            return null
          }
          return {
            id: pickerRowId('favorite', favRef),
            data: {
              modelRef: favRef,
              providerName,
              capabilities: modelEntry?.capabilities,
              isFavorite: true,
              source: 'favorite',
              brokenFavorite,
            },
          }
        })
        .filter((r): r is Row<PickerRowData> => r != null)
      if (favoriteRows.length > 0) {
        out.push({
          id: '__favorites',
          header: t('modelPicker.favoritesHeader'),
          sticky: true,
          rows: favoriteRows,
        })
      }
    }

    // Provider sections — order matches providers prop.
    for (const provider of providers) {
      const rows: Row<PickerRowData>[] = provider.models
        .filter(
          (m) =>
            m.offered !== false &&
            matchesQuery(m.id, provider.name, m.capabilities, query, capabilityKeywords),
        )
        .map((m) => {
          const modelRef: ModelRef = { providerId: provider.id, modelId: m.id }
          return {
            id: pickerRowId('provider', modelRef),
            data: {
              modelRef,
              providerName: provider.name,
              capabilities: m.capabilities,
              isFavorite: favoritesByKey.has(pickerRowId('provider', modelRef)),
              source: 'provider' as const,
            },
          }
        })
      // Unfiltered, a provider with no models keeps its header and `↻`: a refresh is what it needs.
      const noneFetched = provider.models.length === 0 && query.trim() === ''
      if (rows.length === 0 && !noneFetched) continue
      const label = t('modelPicker.sectionHeader', { name: provider.name, count: rows.length })
      out.push({
        id: provider.id,
        header: (
          <ProviderSectionHeader
            label={label}
            refresh={
              canRefresh
                ? {
                    providerId: provider.id,
                    label: t('modelPicker.refreshProvider', { name: provider.name }),
                    tracker: refreshTracker,
                    onRefresh: refreshSection,
                  }
                : undefined
            }
            emptyNote={noneFetched ? t('modelPicker.noModelsFetched') : undefined}
          />
        ),
        headerLabel: label,
        sticky: true,
        rows,
      })
    }

    return out
  }, [
    providers,
    favorites,
    favoritesByKey,
    query,
    capabilityKeywords,
    canRefresh,
    refreshTracker,
    refreshSection,
  ])

  const handleActivate = useCallback(
    (row: Row<PickerRowData>) => {
      onChange(row.data.modelRef)
    },
    [onChange],
  )

  const renderRow = useCallback(
    (row: Row<PickerRowData>) => <PickerRow row={row} onFavoriteToggle={onFavoriteToggle} />,
    [onFavoriteToggle],
  )

  const renderTrigger = useCallback(
    (p: TriggerProps) => (
      <PickerTrigger
        {...p}
        value={value}
        placeholder={placeholder}
        selectedCapabilities={selectedCapabilities}
        brokenState={brokenState}
        disabled={disabled}
        disabledReason={disabledReason}
        ariaInvalid={ariaInvalid}
      />
    ),
    [value, placeholder, selectedCapabilities, brokenState, disabled, disabledReason, ariaInvalid],
  )

  const renderFooter = useCallback(
    () => (
      <CustomAddComposer
        providers={providers}
        query={query}
        defaultProviderId={value?.providerId}
        onCommit={onAddCustom}
      />
    ),
    [providers, query, value?.providerId, onAddCustom],
  )

  const renderEmpty = useCallback(
    (q: string) => (
      <View className="items-center gap-2 px-row-x-md py-6">
        <Text size="sm" variant="muted">
          {providers.length === 0
            ? t('modelPicker.noProviders')
            : t('modelPicker.noMatch', { query: q })}
        </Text>
      </View>
    ),
    [providers.length],
  )

  return (
    <View
      ref={wrapperRef}
      // Takes focus from a forced close only: programmatic, never a Tab stop.
      tabIndex={Platform.OS === 'web' ? -1 : undefined}
      className={className}
    >
      <SearchableOverlayList<PickerRowData>
        searchPlacement="in-overlay"
        open={open}
        onOpenChange={changeOpen}
        ariaLabel={t('modelPicker.placeholder')}
        searchPlaceholder={t('modelPicker.searchPlaceholder')}
        sections={sections}
        selectedRowIds={selectedRowIds}
        initialScrollRowId={initialScrollRowId}
        scrollRequest={scrollRequest}
        matchTriggerWidth
        onQueryChange={setQuery}
        renderTrigger={renderTrigger}
        renderRow={renderRow}
        renderEmpty={renderEmpty}
        renderFooter={renderFooter}
        onActivate={handleActivate}
        escClearsQueryFirst
        sheetSize="tall"
        disabled={disabled}
        aria-invalid={ariaInvalid}
      />
    </View>
  )
}

export { ProviderModelPicker }
export type { Capabilities, ModelEntry, ModelRef, ProviderModelPickerProps, ProviderSource }
