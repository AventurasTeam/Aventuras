import { useEffect, useRef, type ReactElement } from 'react'
import { AccessibilityInfo, Platform, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { useSettingsPaneScroll } from '@/components/shells/settings-pane-scroll'
import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { LIVE_AGENT_IDS, type LiveAgentId } from '@/lib/ai'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import {
  assignmentFault,
  assignmentOps,
  loreMgmtToolCallingOff,
  type AssignmentsDraft,
} from './profiles-panel-state'
import { useAppSettingsSection } from './save-session'

/** A row's handle, for a landing on it. */
export type AssignmentRowHandle = { scrollIntoViewAndFocus: () => void }

type AssignmentsZoneProps = {
  /** Every stored profile; the rows offer the agent profiles. */
  profiles: readonly ModelProfile[]
  stored: Readonly<Record<string, string>>
  draft: AssignmentsDraft
  onDraftChange: (next: AssignmentsDraft) => void
  /** The model a profile has as drafted on its card, else stored. */
  modelOf: (profileId: string) => ModelRef | null
  providers: readonly ProviderInstance[]
  rowRef: (agent: LiveAgentId) => (handle: AssignmentRowHandle | null) => void
}

// Above every card's rank (each card's position from 0), so the bar lists the zone last.
const ZONE_RANK = Number.MAX_SAFE_INTEGER

function agentLabel(agent: LiveAgentId): string {
  return t(`settings:profiles.assignments.agent.${agent}`)
}

function storedOf(stored: Readonly<Record<string, string>>, agent: LiveAgentId): string | null {
  return Object.hasOwn(stored, agent) ? stored[agent] : null
}

// A landing is a go-to: web moves keyboard focus (the pane has scrolled), native the screen reader's.
function focusTrigger(node: View): void {
  if (Platform.OS === 'web') {
    ;(node as unknown as Partial<HTMLElement>).focus?.({ preventScroll: true })
    return
  }
  AccessibilityInfo.sendAccessibilityEvent(node, 'focus')
}

type AssignmentRowProps = {
  agent: LiveAgentId
  value: string | null
  options: SelectOption[]
  onPick: (profileId: string) => void
  warning: boolean
  rowRef: AssignmentsZoneProps['rowRef']
}

function AssignmentRow({
  agent,
  value,
  options,
  onPick,
  warning,
  rowRef,
}: AssignmentRowProps): ReactElement {
  const rowView = useRef<View>(null)
  const trigger = useRef<View>(null)
  const paneScroll = useSettingsPaneScroll()

  useEffect(() => {
    const attach = rowRef(agent)
    attach({
      scrollIntoViewAndFocus: () => {
        if (rowView.current !== null) paneScroll?.scrollIntoView(rowView.current)
        if (trigger.current !== null) focusTrigger(trigger.current)
      },
    })
    return () => attach(null)
  }, [agent, rowRef, paneScroll])

  const label = agentLabel(agent)
  return (
    // Android flattens a layout-only view away, and a measure needs a node.
    <View ref={rowView} testID={`assignment-row-${agent}`} collapsable={false}>
      <FormRow label={label}>
        <View className="gap-1">
          {options.length === 0 ? (
            <Text size="sm" variant="muted">
              {t('settings:profiles.assignments.noProfiles')}
            </Text>
          ) : (
            <Select
              mode="dropdown"
              label={label}
              options={options}
              value={value ?? undefined}
              onValueChange={onPick}
              placeholder={t('settings:profiles.assignments.unassigned')}
              triggerRef={trigger}
            />
          )}
          {warning ? (
            <Text size="xs" className="text-warning">
              {t('settings:profiles.assignments.loreToolsOff')}
            </Text>
          ) : null}
        </View>
      </FormRow>
    </View>
  )
}

/** The Assignments zone: one row per live agent, and its save section. */
export function AssignmentsZone({
  profiles,
  stored,
  draft,
  onDraftChange,
  modelOf,
  providers,
  rowRef,
}: AssignmentsZoneProps): ReactElement {
  const options: SelectOption[] = profiles
    .filter((profile) => profile.kind === 'agent')
    .map((profile) => ({ value: profile.id, label: profile.name }))
  const changed = assignmentOps(stored, draft)
  const fault = assignmentFault(draft, profiles)
  useAppSettingsSection({
    id: 'profiles:assignments',
    tab: 'profiles',
    rank: ZONE_RANK,
    dirtyFields: LIVE_AGENT_IDS.filter((agent) =>
      changed.some((op) => op.kind === 'set-assignment' && op.agent === agent),
    ).map((agent) => t('settings:profiles.assignments.dirty', { agent: agentLabel(agent) })),
    // Read when the session asks, from the store: the props can lag a reload behind.
    getOps: () => assignmentOps(appSettingsStore.getAppSettings().assignments, draft),
    getDraftSnapshot: () => draft,
    invalidReason:
      fault === null
        ? undefined
        : t('settings:profiles.assignments.gone', { agent: agentLabel(fault.agent) }),
    reset: () => onDraftChange({}),
  })

  const valueOf = (agent: LiveAgentId): string | null =>
    Object.hasOwn(draft, agent) ? (draft[agent] ?? null) : storedOf(stored, agent)

  // A row picked back to its stored profile leaves the draft, so a draft key is a changed row.
  const pick = (agent: LiveAgentId, profileId: string) => {
    const next: Partial<Record<LiveAgentId, string | null>> = {}
    for (const other of LIVE_AGENT_IDS) {
      if (other !== agent && Object.hasOwn(draft, other)) next[other] = draft[other] ?? null
    }
    if (profileId !== storedOf(stored, agent)) next[agent] = profileId
    onDraftChange(next)
  }

  return (
    <View testID="assignments-zone" className="gap-3">
      <View className="gap-1">
        <Heading level={3} size="sm">
          {t('settings:profiles.assignments.title')}
        </Heading>
        <Text size="xs" variant="muted">
          {t('settings:profiles.assignments.intro')}
        </Text>
      </View>
      {LIVE_AGENT_IDS.map((agent) => (
        <AssignmentRow
          key={agent}
          agent={agent}
          value={valueOf(agent)}
          options={options}
          onPick={(profileId) => pick(agent, profileId)}
          warning={
            agent === 'lore-mgmt' && loreMgmtToolCallingOff(valueOf(agent), modelOf, providers)
          }
          rowRef={rowRef}
        />
      ))}
    </View>
  )
}
