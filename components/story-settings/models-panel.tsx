import { useRouter } from 'expo-router'
import { ChevronDown, ChevronRight, X } from 'lucide-react-native'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { Platform, Pressable, View } from 'react-native'

import { settingsWindowEditHref } from '@/components/app-settings/settings-links'
import type { ModelSettingsDraft } from '@/components/compounds/model-settings-draft'
import { ModelSettingsForm } from '@/components/compounds/model-settings-form'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { openSetWindow } from '@/components/reader/set-window'
import { useSettingsPaneScroll } from '@/components/shells/settings-pane-scroll'
import { Heading } from '@/components/ui/heading'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { Select } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { modelConfigOf, STORY_OVERRIDE_TARGETS, type StoryOverrideTarget } from '@/lib/ai'
import type { StoryAgentId, StorySettings } from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import {
  availableAgents,
  describeChain,
  invalidReasonText,
  modelsPatchOf,
  overrideProviderMissing,
  overrideRowFromPick,
  overrideSummary,
  rowsDirtyTargets,
  rowsOf,
  savesSameRow,
  type ChainDescription,
  type OverrideRows,
} from './models-panel-state'
import { useStorySettingsSaveSession, useStorySettingsSection } from './save-session'
import { useHeldEdits, type HeldEditsRules } from './use-held-edits'

type ModelsPanelProps = {
  settings: StorySettings
  disabled?: boolean
  disabledReason?: string
  /** A row to open and scroll into view once; the route hands it only while Models is shown. */
  landingSlot?: StoryOverrideTarget | null
  /** Called once a landing is handled, a slot with no row included. */
  onLandingDone?: () => void
}

type OpenRows = ReadonlySet<StoryOverrideTarget>

const NO_MODEL: ModelSettingsDraft = { model: null, settings: {}, customJsonText: '' }
const NO_OPEN_ROWS: OpenRows = new Set()
const NO_SETTINGS = (): ReactNode => null

function targetLabel(target: StoryOverrideTarget): string {
  return target === 'narrative'
    ? t('storySettings:models.narrative')
    : t(`storySettings:models.agent.${target}`)
}

function chainText(chain: ChainDescription): string {
  if (chain.kind === 'broken') return t(`storySettings:models.broken.${chain.failure}`)
  return chain.profileName == null
    ? t('storySettings:models.appDefaultNoProfile', { model: chain.modelId })
    : t('storySettings:models.appDefault', { model: chain.modelId, profile: chain.profileName })
}

const ROW_RULES: HeldEditsRules<OverrideRows> = {
  // Not the baseline: a row held through a save whose re-read failed keeps the one it was edited over.
  same: (edit, stored) => deepEqual(edit?.draft, stored?.draft),
  // Custom JSON as typed can differ from the stored text and hold the same value.
  savesSame: (target, edits, stored) => savesSameRow(target, edits[target], stored[target]),
}

function withTarget(open: OpenRows, target: StoryOverrideTarget): OpenRows {
  return open.has(target) ? open : new Set([...open, target])
}

function withoutTarget(open: OpenRows, target: StoryOverrideTarget): OpenRows {
  if (!open.has(target)) return open
  const next = new Set(open)
  next.delete(target)
  return next
}

/** story-settings.md → An override row: the settings under a toggle, a summary line while closed. */
function SettingsBlock({
  target,
  slotLabel,
  open,
  onToggle,
  summary,
  children,
}: {
  target: StoryOverrideTarget
  slotLabel: string
  open: boolean
  onToggle: () => void
  summary: string
  children: ReactNode
}): ReactElement {
  const isPhone = useTier() === 'phone'
  const label = t(open ? 'storySettings:models.settingsHide' : 'storySettings:models.settingsShow')
  // Every row has the same toggle, so the name carries the slot; it still holds the visible text.
  const name = t(
    open ? 'storySettings:models.settingsHideFor' : 'storySettings:models.settingsShowFor',
    { target: slotLabel },
  )
  return (
    <View className="gap-3">
      <Pressable
        testID={`model-row-${target}-settings-toggle`}
        accessibilityRole="button"
        accessibilityLabel={name}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(
          'flex-row items-center gap-2 self-start rounded-sm',
          isPhone ? 'min-h-touch' : 'min-h-control-md',
          Platform.select({
            web: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
          }),
        )}
      >
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" className="font-medium">
          {label}
        </Text>
      </Pressable>
      {open ? (
        children
      ) : (
        <Text size="sm" variant="muted" testID={`model-row-${target}-summary`}>
          {summary}
        </Text>
      )}
    </View>
  )
}

/**
 * Opens the landing's row and scrolls its head into view, once per landing; a slot with no row is
 * consumed at once. Returns each row's head anchor ref; a row that unmounts takes its entry with it.
 */
function useRowLanding(
  landingSlot: StoryOverrideTarget | null,
  rows: OverrideRows,
  setOpenRows: Dispatch<SetStateAction<OpenRows>>,
  onLandingDone: (() => void) | undefined,
): (target: StoryOverrideTarget) => (view: View | null) => void {
  const paneScroll = useSettingsPaneScroll()
  const anchors = useRef(new Map<StoryOverrideTarget, View>())
  // The slot handled for the landing in hand, so a later edit never lands it again.
  const landed = useRef<StoryOverrideTarget | null>(null)
  useEffect(() => {
    if (landingSlot === null) {
      landed.current = null
      return undefined
    }
    if (landed.current === landingSlot) return undefined
    if (rows[landingSlot] === undefined) {
      landed.current = landingSlot
      onLandingDone?.()
      return undefined
    }
    setOpenRows((prev) => withTarget(prev, landingSlot))
    // The open renders first, so the pane can scroll as far as the open row needs.
    const frame = requestAnimationFrame(() => {
      landed.current = landingSlot
      const anchor = anchors.current.get(landingSlot)
      if (anchor !== undefined) paneScroll?.scrollIntoView(anchor)
      onLandingDone?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [landingSlot, rows, setOpenRows, onLandingDone, paneScroll])
  return useCallback(
    (target: StoryOverrideTarget) => (view: View | null) => {
      if (view === null) anchors.current.delete(target)
      else anchors.current.set(target, view)
    },
    [],
  )
}

/** story-settings.md → Models tab: overrides only, the chain beneath them as a sentinel. */
export function ModelsPanel({
  settings,
  disabled = false,
  disabledReason,
  landingSlot = null,
  onLandingDone,
}: ModelsPanelProps) {
  const router = useRouter()
  const session = useStorySettingsSaveSession()
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const assignments = appSettingsStore.useAppSettings((s) => s.assignments)

  const stored = useMemo(() => rowsOf(settings.models), [settings.models])
  // A cleared row is held as undefined, over the override that is stored.
  const { draft: rows, edit, reset } = useHeldEdits(stored, ROW_RULES)
  // `Add override` rows before a model is picked; not in the patch — an override needs a model.
  const [pending, setPending] = useState<StoryAgentId[]>([])
  // Keyed by slot: a row made this session opens, and a row's entry goes with its override.
  const [openRows, setOpenRows] = useState<OpenRows>(NO_OPEN_ROWS)

  // The chain beneath any override: what the sentinel shows, and what an override copies.
  const config = useMemo(
    () => modelConfigOf({ providers, profiles, assignments }, undefined),
    [providers, profiles, assignments],
  )

  const patch = modelsPatchOf(rows)
  const dirtyTargets = rowsDirtyTargets(rows, settings.models)
  useStorySettingsSection({
    id: 'models',
    tab: 'models',
    dirtyFields: dirtyTargets.map((target) => t(`storySettings:models.field.${target}`)),
    invalidReason: patch.ok ? undefined : invalidReasonText(patch.target, patch.reason),
    // Never called while invalid, since the session refuses first; after a commit, an edit that
    // broke a row reads as moved, so its draft isn't reset away.
    getPatch: () => (patch.ok ? { models: patch.models } : {}),
    reset: () => {
      reset()
      setPending([])
      setOpenRows(NO_OPEN_ROWS)
    },
  })

  const rowAnchorRef = useRowLanding(landingSlot, rows, setOpenRows, onLandingDone)

  const changeRow = (target: StoryOverrideTarget, next: ModelSettingsDraft) => {
    const model = next.model
    if (model === null) return
    if (rows[target] !== undefined) {
      edit((prev) => {
        const current = prev[target]
        return current === undefined ? {} : { [target]: { ...current, draft: { ...next, model } } }
      })
      return
    }
    edit((prev) => ({ [target]: overrideRowFromPick(target, model, prev[target], config) }))
    setOpenRows((prev) => withTarget(prev, target))
    setPending((prev) => prev.filter((agent) => agent !== target))
  }

  const clearRow = (target: StoryOverrideTarget) => {
    edit(() => ({ [target]: undefined }))
    setOpenRows((prev) => withoutTarget(prev, target))
    setPending((prev) => prev.filter((agent) => agent !== target))
  }

  // A push, as the reader's fix actions push, through the session's guard (C4: no story-leave).
  const setWindowFor = (target: StoryOverrideTarget) => (ref: ModelRef) =>
    openSetWindow({
      href: () => settingsWindowEditHref(ref.providerId, ref.modelId),
      guard: session.requestLeave,
      open: (href) => router.push(href),
      fields: { target },
    })

  const shownTargets = STORY_OVERRIDE_TARGETS.filter(
    (target) => target === 'narrative' || rows[target] !== undefined || pending.includes(target),
  )
  const addable = availableAgents(rows, pending)
  const noProviders = providers.length === 0
  const addDisabledReason = disabled
    ? disabledReason
    : noProviders
      ? t('storySettings:models.noProviders')
      : undefined

  return (
    <View testID="models-panel" className="gap-4">
      <View className="gap-0.5">
        <Heading level={3}>{t('storySettings:models.heading')}</Heading>
        <Text size="sm" variant="muted">
          {t('storySettings:models.intro')}
        </Text>
      </View>

      {noProviders ? (
        <Text size="sm" variant="muted">
          {t('storySettings:models.noProviders')}
        </Text>
      ) : null}

      {shownTargets.map((target) => {
        const row = rows[target]
        const chain = describeChain(target, config)
        const providerGone =
          row !== undefined && overrideProviderMissing(row.draft.model, providers)
        const label = targetLabel(target)
        return (
          <View key={target}>
            {/* Zero height: the pane centres a row's head here, whatever the row's height.
                Android flattens a layout-only view away, and a measure needs a node. */}
            <View
              ref={rowAnchorRef(target)}
              testID={`model-anchor-${target}`}
              collapsable={false}
            />
            <View testID={`model-row-${target}`} className="gap-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="font-medium">{label}</Text>
                {row !== undefined || target !== 'narrative' ? (
                  <IconAction
                    icon={X}
                    size="sm"
                    label={
                      row !== undefined
                        ? t('storySettings:models.clearOverride', { target: label })
                        : t('storySettings:models.removeRow', { target: label })
                    }
                    disabled={disabled}
                    disabledReason={disabledReason}
                    onPress={() => clearRow(target)}
                  />
                ) : null}
              </View>
              {row !== undefined ? (
                providerGone ? (
                  <Text size="sm" className="text-warning">
                    {t('storySettings:models.overrideProviderMissing')}
                  </Text>
                ) : null
              ) : chain.kind === 'broken' ? (
                <Text size="sm" className="text-warning">
                  {chainText(chain)}
                </Text>
              ) : (
                <Text size="sm" variant="muted" className="italic">
                  {chainText(chain)}
                </Text>
              )}
              <ModelSettingsForm
                owner={{ kind: 'override', target }}
                value={row?.draft ?? NO_MODEL}
                onChange={(next) => changeRow(target, next)}
                onSetWindow={setWindowFor(target)}
                placeholder={t('storySettings:models.pickModel')}
                settingsWrapper={
                  row === undefined
                    ? NO_SETTINGS
                    : (fields) => (
                        <SettingsBlock
                          target={target}
                          slotLabel={label}
                          open={openRows.has(target)}
                          onToggle={() =>
                            setOpenRows((prev) =>
                              prev.has(target)
                                ? withoutTarget(prev, target)
                                : withTarget(prev, target),
                            )
                          }
                          summary={overrideSummary(row.draft.settings)}
                        >
                          {fields}
                        </SettingsBlock>
                      )
                }
                disabled={disabled}
                disabledReason={disabledReason}
                testID={`model-row-${target}-form`}
              />
            </View>
          </View>
        )
      })}

      <Select
        mode="dropdown"
        label={t('storySettings:models.addOverrideLabel')}
        placeholder={t('storySettings:models.addOverride')}
        value={undefined}
        options={addable.map((agent) => ({
          value: agent,
          label: t(`storySettings:models.agent.${agent}`),
          description: chainText(describeChain(agent, config)),
        }))}
        renderRow={({ option }) => (
          <View className="flex-1">
            <Text size="sm">{option.label}</Text>
            {option.description != null ? (
              <Text size="xs" variant="muted">
                {option.description}
              </Text>
            ) : null}
          </View>
        )}
        onValueChange={(value) => {
          const agent = addable.find((candidate) => candidate === value)
          if (agent != null) setPending((prev) => [...prev, agent])
        }}
        disabled={disabled || noProviders || addable.length === 0}
        disabledReason={addDisabledReason}
      />
    </View>
  )
}

export type { ModelsPanelProps }
