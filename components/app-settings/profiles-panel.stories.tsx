import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import {
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { AppSettingsOp } from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  type AppSettingsConfig,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { t } from '@/lib/i18n'
import { hydrateAppSettings } from '@/lib/stores'

import { ProfilesPanel, type ProfilesPanelWriters } from './profiles-panel'
import { AppSettingsSaveSessionProvider } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'
import type { SettingsLink } from './settings-links'
import type { AppSettingsRailTabId } from './tabs'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

// OpenAI-compatible with no fetched list: no key needed, nothing reads as missing from a catalog.
const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const ANTHROPIC_NO_KEY: ProviderInstance = {
  id: 'prov_claude',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: '',
  favoriteModelIds: [],
}
const LISTED: ProviderInstance = {
  id: 'prov_listed',
  type: 'openai-compatible',
  displayName: 'Listed server',
  apiKey: '',
  endpoint: 'http://localhost:1235/v1',
  favoriteModelIds: [],
  cachedAt: 1_700_000_000_000,
  cachedModels: [{ id: 'qwen-listed', listed: true }],
}

const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: LOCAL.id, modelId: 'qwen-a' },
}
const UNSET_NARRATIVE: ModelProfile = { id: NARRATIVE.id, kind: 'narrative', name: 'Narrative' }
const FAST: ModelProfile = {
  id: 'prof_fast',
  kind: 'agent',
  name: 'Fast tasks',
  description: 'Cheap routine agents',
  modelRef: { providerId: LOCAL.id, modelId: 'qwen-b' },
  reasoning: 'low',
}
const HEAVY: ModelProfile = {
  id: 'prof_heavy',
  kind: 'agent',
  name: 'Heavy reasoning',
  description: 'Chapter close',
  modelRef: { providerId: LOCAL.id, modelId: 'qwen-c' },
  reasoning: 'high',
}
const ORPHAN: ModelProfile = {
  id: 'prof_orphan',
  kind: 'agent',
  name: 'Orphaned',
  modelRef: { providerId: 'prov_gone', modelId: 'qwen-z' },
}

const NAME = t('settings:profiles.card.name')
const DESCRIPTION = t('settings:profiles.card.description')
// The label carries the platform's shortcut hint after the word.
const SAVE = new RegExp(`^${t('saveBar.save')}`)

type Seed = Partial<
  Pick<AppSettingsConfig, 'providers' | 'profiles' | 'assignments' | 'defaultProviderId'>
>

/** What landings scrolled to, oldest first; each story's seed empties it. */
const scrolled: Element[] = []

/** What saves committed, oldest first; each story's seed empties it. */
const committed: AppSettingsOp[][] = []
const recordCommit = async (ops: AppSettingsOp[]) => {
  committed.push(ops)
}

/** Defaults: LOCAL, and the narrative profile with Fast tasks and Heavy reasoning. */
const seed =
  (state: Seed = {}) =>
  async () => {
    scrolled.length = 0
    committed.length = 0
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL],
      profiles: [NARRATIVE, FAST, HEAVY],
      ...state,
    }))
  }

// As the shell's pane does on web, and recorded, so a play can say what a landing scrolled to.
const RECORDING_PANE: SettingsPaneScroll = {
  scrollIntoView: (view) => {
    const node = view as unknown as Element
    scrolled.push(node)
    node.scrollIntoView({ block: 'center', behavior: 'instant' })
  },
}

type LinkButton = { label: string; link: SettingsLink }

const profileLink = (profileId: string): SettingsLink => ({
  tab: 'profiles',
  request: { kind: 'profile', profileId },
})

const slotLink = (slot: string): SettingsLink => ({
  tab: 'profiles',
  request: { kind: 'slot', slot },
})

const NO_LINK_REQUEST: SettingsLinkRequest = { seq: 0, link: { tab: null, request: null } }
const noCommit = async (_ops: AppSettingsOp[]) => {}
const SHOW_TAB = 'Show the Profiles tab'

type PanelHostProps = {
  /** A button per link; each press hands the mounted panel its link as a new arrival. */
  links?: readonly LinkButton[]
  writers?: Partial<ProfilesPanelWriters>
  onCommit?: (ops: AppSettingsOp[]) => Promise<void>
  /** Starts with Profiles not the shown tab; a button shows it. */
  inactive?: boolean
}

/** The tab as the route hosts it: one session, the panel in a scroller, the bar below. */
function PanelHost({ links = [], writers, onCommit = noCommit, inactive = false }: PanelHostProps) {
  const [linkRequest, setLinkRequest] = useState(NO_LINK_REQUEST)
  const [requestedTab, setRequestedTab] = useState<AppSettingsRailTabId | null>(null)
  const [active, setActive] = useState(!inactive)
  return (
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      <SettingsPaneScrollContext.Provider value={RECORDING_PANE}>
        <View style={{ height: 640 }}>
          <TierMark />
          <View className="flex-row flex-wrap items-center gap-2 px-4">
            {active ? null : (
              <Button variant="ghost" size="sm" onPress={() => setActive(true)}>
                <Text>{SHOW_TAB}</Text>
              </Button>
            )}
            {links.map(({ label, link }) => (
              <Button
                key={label}
                variant="ghost"
                size="sm"
                onPress={() => setLinkRequest((current) => ({ seq: current.seq + 1, link }))}
              >
                <Text>{label}</Text>
              </Button>
            ))}
            <Text testID="requested-tab" size="xs">
              {requestedTab ?? ''}
            </Text>
          </View>
          <ScrollView
            className="flex-1"
            contentContainerClassName="gap-4 p-4"
            keyboardShouldPersistTaps="handled"
          >
            <ProfilesPanel
              linkRequest={linkRequest}
              active={active}
              requestTab={setRequestedTab}
              writers={writers}
            />
          </ScrollView>
          <AppSettingsSaveBar enabled />
        </View>
      </SettingsPaneScrollContext.Provider>
    </AppSettingsSaveSessionProvider>
  )
}

const meta: Meta<typeof ProfilesPanel> = {
  title: 'Compounds/AppSettings/ProfilesPanel',
  component: ProfilesPanel,
  parameters: { layout: 'fullscreen' },
  render: () => <PanelHost />,
}

export default meta
type Story = StoryObj<typeof ProfilesPanel>

const headerOf = (profile: ModelProfile) =>
  t('settings:profiles.card.headerLabel', { name: profile.name })

async function cardOf(profile: ModelProfile): Promise<HTMLElement> {
  return screen.findByTestId(`profile-card-${profile.id}`, {}, WAIT)
}

async function toggleCard(card: HTMLElement, profile: ModelProfile) {
  await userEvent.click(within(card).getByRole('button', { name: headerOf(profile) }))
}

async function expectOpen(card: HTMLElement) {
  await waitFor(() => expect(within(card).getByRole('textbox', { name: NAME })).toBeVisible(), WAIT)
}

/** A collapsed body either unmounts or hides; either way its name field isn't shown. */
async function expectCollapsed(card: HTMLElement) {
  await waitFor(() => {
    const field = within(card).queryByRole('textbox', { name: NAME })
    if (field !== null) expect(field).not.toBeVisible()
  }, WAIT)
}

async function expectProblem(card: HTMLElement, text: string) {
  const problem = await within(card).findByTestId('profile-problem', {}, WAIT)
  expect(problem).toHaveTextContent(text)
}

async function expectBarLists(label: string) {
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  await waitFor(() => expect(within(bar).getByRole('status')).toHaveTextContent(label), WAIT)
}

async function expectScrolledTo(testID: string) {
  await waitFor(() => expect(scrolled[scrolled.length - 1]).toBe(screen.getByTestId(testID)), WAIT)
}

/** Two frames: long enough for a landing that wrongly ran to have opened and scrolled. */
async function twoFrames() {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}

/** No model: the narrative card's head says so, and it has no ⋯. */
export const NarrativeNoModel: Story = {
  beforeEach: seed({ profiles: [UNSET_NARRATIVE, FAST] }),
  play: async () => {
    const card = await screen.findByTestId('narrative-profile-card', {}, WAIT)
    expect(within(card).getByText(t('settings:profiles.narrative.title'))).toBeVisible()
    await expectProblem(card, t('settings:profiles.problem.noModel'))
    expect(
      within(card).queryByRole('button', {
        name: t('settings:profiles.card.menuLabel', { name: 'Narrative' }),
      }),
    ).toBeNull()
  },
}

/** The model's provider is gone. */
export const NarrativeProviderMissing: Story = {
  beforeEach: seed({
    profiles: [{ ...NARRATIVE, modelRef: { providerId: 'prov_gone', modelId: 'qwen-a' } }],
  }),
  play: async () => {
    const card = await screen.findByTestId('narrative-profile-card', {}, WAIT)
    await expectProblem(card, t('settings:profiles.problem.providerMissing'))
  },
}

/** A native provider with no key: the line's `open Providers` switches tabs through requestTab. */
export const NarrativeKeyMissing: Story = {
  beforeEach: seed({
    providers: [ANTHROPIC_NO_KEY],
    profiles: [
      { ...NARRATIVE, modelRef: { providerId: ANTHROPIC_NO_KEY.id, modelId: 'claude-opus-5-5' } },
    ],
  }),
  play: async () => {
    const card = await screen.findByTestId('narrative-profile-card', {}, WAIT)
    await expectProblem(card, t('settings:profiles.problem.keyMissing'))
    await userEvent.click(
      within(card).getByRole('button', { name: t('settings:profiles.problem.openProviders') }),
    )
    await waitFor(
      () => expect(screen.getByTestId('requested-tab')).toHaveTextContent('providers'),
      WAIT,
    )
  },
}

/** A fetched list that lacks the model. */
export const NarrativeModelNotInCatalog: Story = {
  beforeEach: seed({
    providers: [LISTED],
    profiles: [{ ...NARRATIVE, modelRef: { providerId: LISTED.id, modelId: 'qwen-gone' } }],
  }),
  play: async () => {
    const card = await screen.findByTestId('narrative-profile-card', {}, WAIT)
    await expectProblem(
      card,
      t('settings:profiles.problem.modelNotInCatalog', { model: 'qwen-gone' }),
    )
  },
}

/** A working narrative profile shows no error line. */
export const NarrativeHealthy: Story = {
  beforeEach: seed(),
  play: async () => {
    const card = await screen.findByTestId('narrative-profile-card', {}, WAIT)
    expect(within(card).queryByTestId('profile-problem')).toBeNull()
  },
}

async function accordionPlay(tier: 'desktop' | 'phone') {
  await waitForTier(tier, WAIT)
  await expect(
    screen.findByRole(
      'heading',
      { name: t('settings:profiles.agents.heading', { count: 3 }) },
      WAIT,
    ),
  ).resolves.toBeVisible()
  const fast = await cardOf(FAST)
  const heavy = await cardOf(HEAVY)
  const orphan = await cardOf(ORPHAN)
  expect(within(fast).getByText('Cheap routine agents')).toBeVisible()
  await expectCollapsed(fast)
  await expectCollapsed(heavy)
  // The error line shows on the head, collapsed.
  await expectProblem(orphan, t('settings:profiles.problem.providerMissing'))
  expect(within(fast).queryByTestId('profile-problem')).toBeNull()

  await toggleCard(fast, FAST)
  await expectOpen(fast)
  expect(within(fast).getByRole('textbox', { name: NAME })).toHaveValue('Fast tasks')
  expect(within(fast).getByRole('textbox', { name: DESCRIPTION })).toHaveValue(
    'Cheap routine agents',
  )
  // Multi-open: a second card opens beside the first.
  await toggleCard(heavy, HEAVY)
  await expectOpen(heavy)
  await expectOpen(fast)
}

/** The agent profiles collapsed by default, a count in the heading, each card's head and body. */
export const AgentProfilesAccordion: Story = {
  beforeEach: seed({ profiles: [NARRATIVE, FAST, HEAVY, ORPHAN] }),
  play: () => accordionPlay('desktop'),
}

export const AgentProfilesAccordionPhone: Story = {
  globals: PHONE,
  beforeEach: seed({ profiles: [NARRATIVE, FAST, HEAVY, ORPHAN] }),
  play: () => accordionPlay('phone'),
}

/** An edit rides the session under the card's name; a taken name is refused inline and on the bar. */
export const CardEditListsItsFields: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const fast = await cardOf(FAST)
    await toggleCard(fast, FAST)
    await expectOpen(fast)
    const name = within(fast).getByRole('textbox', { name: NAME })
    await userEvent.type(name, ' 2')
    await expectBarLists(
      t('settings:profiles.dirty.field', {
        name: 'Fast tasks',
        field: t('settings:profiles.dirty.fields.name'),
      }),
    )

    await userEvent.clear(name)
    await userEvent.type(name, 'heavy reasoning')
    const reason = t('settings:profiles.card.fault', {
      name: 'Fast tasks',
      reason: t('settings:profiles.card.faults.nameTaken'),
    })
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await within(bar).findByRole('button', { name: reason }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
    expect(within(fast).getByText(t('settings:profiles.card.faults.nameTaken'))).toBeVisible()
  },
}

async function renameCard(profile: ModelProfile, name: string): Promise<HTMLElement> {
  const card = await cardOf(profile)
  await toggleCard(card, profile)
  await expectOpen(card)
  const field = within(card).getByRole('textbox', { name: NAME })
  await userEvent.clear(field)
  await userEvent.type(field, name)
  return card
}

const nameTakenBy = (profile: ModelProfile) =>
  t('settings:profiles.card.fault', {
    name: profile.name,
    reason: t('settings:profiles.card.faults.nameTaken'),
  })

/** Two cards drafted to one name no stored profile has: each refuses it, and Save is blocked. */
export const TwoCardsDraftedToOneName: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const heavy = await renameCard(HEAVY, 'Quick')
    const fast = await renameCard(FAST, ' quick')
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await within(bar).findByRole('button', { name: nameTakenBy(FAST) }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
    const taken = t('settings:profiles.card.faults.nameTaken')
    expect(within(fast).getByText(taken)).toBeVisible()
    expect(within(heavy).getByText(taken)).toBeVisible()

    // Heavy reasoning shown first, its section's reason leads the bar: it refuses the name too.
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL],
      profiles: [NARRATIVE, HEAVY, FAST],
    }))
    await within(bar).findByRole('button', { name: nameTakenBy(HEAVY) }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
  },
}

const swapCommits = fn(async (_ops: AppSettingsOp[]) => {})

/** Two cards swapping names: the names saved stay unique, so Save writes both. */
export const TwoCardsSwapNames: Story = {
  beforeEach: async () => {
    swapCommits.mockClear()
    await seed()()
  },
  render: () => <PanelHost onCommit={swapCommits} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const fast = await renameCard(FAST, 'Heavy reasoning')
    const heavy = await renameCard(HEAVY, 'fast tasks')
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const save = within(bar).getByRole('button', { name: SAVE })
    await waitFor(() => expect(save).toBeEnabled(), WAIT)
    const taken = t('settings:profiles.card.faults.nameTaken')
    expect(within(fast).queryByText(taken)).toBeNull()
    expect(within(heavy).queryByText(taken)).toBeNull()
    await userEvent.click(save)
    await waitFor(() => expect(swapCommits).toHaveBeenCalledTimes(1), WAIT)
    expect(swapCommits.mock.calls[0][0]).toStrictEqual([
      {
        kind: 'patch-profile',
        profileId: 'prof_fast',
        patch: { set: { name: 'Heavy reasoning' } },
      },
      { kind: 'patch-profile', profileId: 'prof_heavy', patch: { set: { name: 'fast tasks' } } },
    ])
  },
}

/** The bar lists dirty cards in the order they show, not by id (Heavy reasoning shows first here). */
export const DirtyCardsListInDisplayOrder: Story = {
  beforeEach: seed({ profiles: [NARRATIVE, HEAVY, FAST] }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    for (const profile of [FAST, HEAVY]) {
      const card = await cardOf(profile)
      await toggleCard(card, profile)
      await expectOpen(card)
      await userEvent.type(within(card).getByRole('textbox', { name: NAME }), ' 2')
    }
    const nameField = t('settings:profiles.dirty.fields.name')
    const heavyLabel = t('settings:profiles.dirty.field', {
      name: 'Heavy reasoning',
      field: nameField,
    })
    const fastLabel = t('settings:profiles.dirty.field', { name: 'Fast tasks', field: nameField })
    await expectBarLists(fastLabel)
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const listed = within(bar).getByRole('status').textContent ?? ''
    expect(listed.indexOf(heavyLabel)).toBeGreaterThanOrEqual(0)
    expect(listed.indexOf(heavyLabel)).toBeLessThan(listed.indexOf(fastLabel))
  },
}

/** A profile that leaves the store takes its open state with it: back, its card is collapsed. */
export const OpenStateForgetsAGoneProfile: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const heavy = await cardOf(HEAVY)
    await toggleCard(heavy, HEAVY)
    await expectOpen(heavy)
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL],
      profiles: [NARRATIVE, FAST],
    }))
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL],
      profiles: [NARRATIVE, FAST, HEAVY],
    }))
    await expectCollapsed(await cardOf(HEAVY))
  },
}

const LAND_FAST = 'Land on Fast tasks'
const LAND_HEAVY = 'Land on Heavy reasoning'

async function landingPlay(tier: 'desktop' | 'phone') {
  await waitForTier(tier, WAIT)
  const heavy = await cardOf(HEAVY)
  await expectCollapsed(heavy)
  await userEvent.click(screen.getByRole('button', { name: LAND_HEAVY }))
  await expectOpen(heavy)
  await expectScrolledTo(`profile-anchor-${HEAVY.id}`)
}

/** A profileId link opens its card and scrolls the card's head into view. */
export const LandingOpensAndScrollsToItsCard: Story = {
  beforeEach: seed(),
  render: () => <PanelHost links={[{ label: LAND_HEAVY, link: profileLink(HEAVY.id) }]} />,
  play: () => landingPlay('desktop'),
}

export const LandingOpensAndScrollsToItsCardPhone: Story = {
  globals: PHONE,
  beforeEach: seed(),
  render: () => <PanelHost links={[{ label: LAND_HEAVY, link: profileLink(HEAVY.id) }]} />,
  play: () => landingPlay('phone'),
}

/** A link that arrives while Profiles isn't shown lands once the tab shows. */
export const LandingWaitsForTheTab: Story = {
  beforeEach: seed(),
  render: () => <PanelHost inactive links={[{ label: LAND_HEAVY, link: profileLink(HEAVY.id) }]} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const heavy = await cardOf(HEAVY)
    await userEvent.click(screen.getByRole('button', { name: LAND_HEAVY }))
    await twoFrames()
    await expectCollapsed(heavy)
    expect(scrolled).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: SHOW_TAB }))
    await expectOpen(heavy)
    await expectScrolledTo(`profile-anchor-${HEAVY.id}`)
  },
}

/** A second link reaches the mounted panel: same panel node, the first card's draft and open state kept. */
export const NewParametersLandWithoutRemount: Story = {
  beforeEach: seed(),
  render: () => (
    <PanelHost
      links={[
        { label: LAND_FAST, link: profileLink(FAST.id) },
        { label: LAND_HEAVY, link: profileLink(HEAVY.id) },
      ]}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const panel = await screen.findByTestId('profiles-panel', {}, WAIT)
    await userEvent.click(screen.getByRole('button', { name: LAND_FAST }))
    const fast = await cardOf(FAST)
    await expectOpen(fast)
    await userEvent.type(within(fast).getByRole('textbox', { name: NAME }), ' 2')

    await userEvent.click(screen.getByRole('button', { name: LAND_HEAVY }))
    const heavy = await cardOf(HEAVY)
    await expectOpen(heavy)
    await expectScrolledTo(`profile-anchor-${HEAVY.id}`)
    expect(screen.getByTestId('profiles-panel')).toBe(panel)
    expect(within(fast).getByRole('textbox', { name: NAME })).toHaveValue('Fast tasks 2')
  },
}

// Heavy reasoning's model has tool calling detected on and overridden off.
const LOCAL_TOOLS_OFF: ProviderInstance = {
  ...LOCAL,
  cachedModels: [{ id: 'qwen-c', capabilities: { toolCalling: true } }],
  capabilityOverrides: { 'qwen-c': { toolCalling: false } },
}
const ASSIGNED = {
  classifier: FAST.id,
  suggestion: 'prof_deleted',
  'lore-mgmt': HEAVY.id,
}

const agentLabel = (agent: 'classifier' | 'suggestion' | 'lore-mgmt' | 'wizard-assist') =>
  t(`settings:profiles.assignments.agent.${agent}`)

async function rowOf(agent: 'classifier' | 'suggestion' | 'lore-mgmt' | 'wizard-assist') {
  return screen.findByTestId(`assignment-row-${agent}`, {}, WAIT)
}

async function triggerOf(agent: 'classifier' | 'suggestion' | 'lore-mgmt' | 'wizard-assist') {
  return within(await rowOf(agent)).getByRole('button', { name: agentLabel(agent) })
}

async function pick(
  agent: 'classifier' | 'suggestion' | 'lore-mgmt' | 'wizard-assist',
  profile: ModelProfile,
) {
  await userEvent.click(await triggerOf(agent))
  await userEvent.click(await screen.findByRole('option', { name: profile.name }, WAIT))
  await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
}

async function assignmentRowsPlay(tier: 'desktop' | 'phone') {
  await waitForTier(tier, WAIT)
  for (const agent of ['classifier', 'suggestion', 'lore-mgmt', 'wizard-assist'] as const) {
    expect(await rowOf(agent)).toBeVisible()
  }
  expect(screen.queryByTestId('assignment-row-translation')).toBeNull()
  expect(screen.queryByTestId('assignment-row-retrieval')).toBeNull()

  expect(await triggerOf('classifier')).toHaveTextContent('Fast tasks')
  // Naming a deleted profile, and unset, both read as unassigned.
  const unassigned = t('settings:profiles.assignments.unassigned')
  expect(await triggerOf('suggestion')).toHaveTextContent(unassigned)
  expect(await triggerOf('wizard-assist')).toHaveTextContent(unassigned)

  const warning = t('settings:profiles.assignments.loreToolsOff')
  expect(within(await rowOf('lore-mgmt')).getByText(warning)).toBeVisible()
  expect(within(await rowOf('classifier')).queryByText(warning)).toBeNull()
}

/** The live agents' rows, an unassigned row and the lore-mgmt tool-calling warning. */
export const AssignmentsZoneRowsAndWarning: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: () => assignmentRowsPlay('desktop'),
}

export const AssignmentsZoneRowsAndWarningPhone: Story = {
  globals: PHONE,
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: () => assignmentRowsPlay('phone'),
}

/** A pick is a draft on the bar, saved as one set op; picked back, the row is clean again. */
export const PickingAProfileMarksTheRowDirty: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  render: () => <PanelHost onCommit={recordCommit} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await triggerOf('wizard-assist'))
    // The narrative profile is never an assignment's option.
    await screen.findByRole('option', { name: 'Fast tasks' }, WAIT)
    expect(screen.queryByRole('option', { name: 'Narrative' })).toBeNull()
    await userEvent.click(screen.getByRole('option', { name: 'Heavy reasoning' }))
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('wizard-assist') }),
    )

    // The warning follows the lore-mgmt row's pick, not the stored assignment.
    await pick('lore-mgmt', FAST)
    await waitFor(
      async () =>
        expect(
          within(await rowOf('lore-mgmt')).queryByText(
            t('settings:profiles.assignments.loreToolsOff'),
          ),
        ).toBeNull(),
      WAIT,
    )
    await pick('lore-mgmt', HEAVY)

    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await userEvent.click(within(bar).getByRole('button', { name: SAVE }))
    await waitFor(
      () =>
        expect(committed).toStrictEqual([
          [{ kind: 'set-assignment', agent: 'wizard-assist', profileId: HEAVY.id }],
        ]),
      WAIT,
    )

    await pick('classifier', HEAVY)
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('classifier') }),
    )
    await pick('classifier', FAST)
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
  },
}

/** A row picked back to its stored profile holds no draft: a later reload shows the new stored one. */
export const PickingBackLeavesNoDraft: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('classifier', HEAVY)
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('classifier') }),
    )
    await pick('classifier', FAST)
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL_TOOLS_OFF],
      profiles: [NARRATIVE, FAST, HEAVY],
      assignments: { ...ASSIGNED, classifier: HEAVY.id },
    }))
    await waitFor(
      async () => expect(await triggerOf('classifier')).toHaveTextContent('Heavy reasoning'),
      WAIT,
    )
    expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

/** The bar lists the Assignments zone after every card, whatever was edited first. */
export const AssignmentsListAfterTheCards: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('wizard-assist', HEAVY)
    const fast = await cardOf(FAST)
    await toggleCard(fast, FAST)
    await expectOpen(fast)
    await userEvent.type(within(fast).getByRole('textbox', { name: NAME }), ' 2')
    const cardLabel = t('settings:profiles.dirty.field', {
      name: 'Fast tasks',
      field: t('settings:profiles.dirty.fields.name'),
    })
    const rowLabel = t('settings:profiles.assignments.dirty', {
      agent: agentLabel('wizard-assist'),
    })
    await expectBarLists(cardLabel)
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const listed = within(bar).getByRole('status').textContent ?? ''
    expect(listed.indexOf(cardLabel)).toBeGreaterThanOrEqual(0)
    expect(listed.indexOf(cardLabel)).toBeLessThan(listed.indexOf(rowLabel))
  },
}

/** A dirty row whose profile leaves the store refuses the save, naming the row. */
export const AssignmentNamingAGoneProfileIsInvalid: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('wizard-assist', FAST)
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL_TOOLS_OFF],
      profiles: [NARRATIVE, HEAVY],
      assignments: { 'lore-mgmt': HEAVY.id },
    }))
    const reason = t('settings:profiles.assignments.gone', { agent: agentLabel('wizard-assist') })
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await within(bar).findByRole('button', { name: reason }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
  },
}

/** No agent profiles: each row says to create one, and offers no picker. */
export const AssignmentsWithNoAgentProfiles: Story = {
  beforeEach: seed({ profiles: [NARRATIVE] }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    for (const agent of ['classifier', 'suggestion', 'lore-mgmt', 'wizard-assist'] as const) {
      const row = await rowOf(agent)
      expect(within(row).getByText(t('settings:profiles.assignments.noProfiles'))).toBeVisible()
      expect(within(row).queryByRole('button', { name: agentLabel(agent) })).toBeNull()
    }
  },
}

const LAND_SUGGESTION = 'Land on the suggestion slot'
const LAND_CLASSIFIER = 'Land on the classifier slot'

/** A slot with no stored profile lands on its row: scrolled into view, its picker focused. */
export const SlotLandingFocusesTheRow: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  render: () => <PanelHost links={[{ label: LAND_SUGGESTION, link: slotLink('suggestion') }]} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(screen.getByRole('button', { name: LAND_SUGGESTION }))
    await expectScrolledTo('assignment-row-suggestion')
    await waitFor(async () => expect(await triggerOf('suggestion')).toHaveFocus(), WAIT)
  },
}

/** A slot whose assignment names a stored profile lands on that profile's card. */
export const SlotLandingOpensTheAssignedCard: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  render: () => <PanelHost links={[{ label: LAND_CLASSIFIER, link: slotLink('classifier') }]} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(screen.getByRole('button', { name: LAND_CLASSIFIER }))
    await expectOpen(await cardOf(FAST))
    await expectScrolledTo(`profile-anchor-${FAST.id}`)
  },
}
