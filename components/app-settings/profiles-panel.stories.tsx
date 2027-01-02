import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import {
  hearWebUser,
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  ProfileNameTakenError,
  type AppSettingsOp,
  type CreateProfileInput,
} from '@/lib/actions'
import type { LiveAgentId } from '@/lib/ai'
import {
  AGENT_IDS,
  APP_SETTINGS_DEFAULTS,
  type AppSettingsConfig,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings, type AppSettingsSnapshot } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import { ProfilesPanel, type ProfilesPanelWriters } from './profiles-panel'
import { AppSettingsSaveSessionProvider } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'
import type { ProfilesLinkSlot, SettingsLink } from './settings-links'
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
  onUserAct: hearWebUser,
}

type LinkButton = { label: string; link: SettingsLink }

const profileLink = (profileId: string): SettingsLink => ({
  tab: 'profiles',
  request: { kind: 'profile', profileId },
})

const slotLink = (slot: ProfilesLinkSlot): SettingsLink => ({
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
  onSaveFailed?: (error: unknown) => void
  /** Starts with Profiles not the shown tab; a button shows it. */
  inactive?: boolean
}

/** The tab as the route hosts it: one session, the panel in a scroller, the bar below. */
function PanelHost({
  links = [],
  writers,
  onCommit = noCommit,
  onSaveFailed,
  inactive = false,
}: PanelHostProps) {
  const [linkRequest, setLinkRequest] = useState(NO_LINK_REQUEST)
  const [requestedTab, setRequestedTab] = useState<AppSettingsRailTabId | null>(null)
  const [active, setActive] = useState(!inactive)
  return (
    <AppSettingsSaveSessionProvider onCommit={onCommit} onSaveFailed={onSaveFailed}>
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
  // The error line shows on the head, collapsed, and the card's border turns red.
  await expectProblem(orphan, t('settings:profiles.problem.providerMissing'))
  // AccordionItem puts its className on a box inside the testID'd element.
  expect(orphan.querySelector('.border-danger')).not.toBeNull()
  expect(within(fast).queryByTestId('profile-problem')).toBeNull()
  expect(fast.querySelector('.border-danger')).toBeNull()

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

/** An edit rides the session under the card's name; a taken name is refused inline and on bar. */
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

// Another writer's profile, landed in the row before the save: the store re-reads it on refusal.
const SCOUT: ModelProfile = { id: 'prof_scout', kind: 'agent', name: 'scout' }

const refusedCommits = fn(async (_ops: AppSettingsOp[]) => {
  await restoreWith((current) => ({ ...current, profiles: [...current.profiles, SCOUT] }))
  throw new ProfileNameTakenError(['Scout'])
})
const saveFailed = fn((_error: unknown) => {})

/** A rename the write refuses for a name taken since: the card shows it taken, its draft kept. */
export const RenameSaveRefusedAtWrite: Story = {
  beforeEach: async () => {
    refusedCommits.mockClear()
    saveFailed.mockClear()
    await seed()()
  },
  render: () => <PanelHost onCommit={refusedCommits} onSaveFailed={saveFailed} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const fast = await renameCard(FAST, 'Scout')
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const save = within(bar).getByRole('button', { name: SAVE })
    await waitFor(() => expect(save).toBeEnabled(), WAIT)
    await userEvent.click(save)
    await waitFor(() => expect(refusedCommits).toHaveBeenCalledTimes(1), WAIT)
    await within(bar).findByRole('button', { name: nameTakenBy(FAST) }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
    expect(within(fast).getByText(t('settings:profiles.card.faults.nameTaken'))).toBeVisible()
    expect(within(fast).getByRole('textbox', { name: NAME })).toHaveValue('Scout')
    // Refused, not failed: no save-failed report.
    expect(saveFailed).not.toHaveBeenCalled()
  },
}

/** The bar lists dirty cards in the order they show, not by id (Heavy reasoning is first). */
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
    // Heavy reasoning was edited last, so its label publishes last.
    await expectBarLists(heavyLabel)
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

/** A collapsed card keeps its draft: the bar still lists the edit, and reopened it shows it. */
export const CollapsingACardKeepsItsDraft: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const fast = await cardOf(FAST)
    await toggleCard(fast, FAST)
    await expectOpen(fast)
    await userEvent.type(within(fast).getByRole('textbox', { name: NAME }), ' 2')
    const label = t('settings:profiles.dirty.field', {
      name: 'Fast tasks',
      field: t('settings:profiles.dirty.fields.name'),
    })
    await expectBarLists(label)

    await toggleCard(fast, FAST)
    await expectCollapsed(fast)
    // Long enough for a collapse that wrongly reset the draft to have cleared the bar.
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expectBarLists(label)
    await toggleCard(fast, FAST)
    await expectOpen(fast)
    expect(within(fast).getByRole('textbox', { name: NAME })).toHaveValue('Fast tasks 2')
  },
}

/** A dirty card whose profile leaves the store some other way keeps its section, refusing Save. */
export const ADraftOfAProfileGoneElsewhereRefusesTheSave: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(HEAVY)
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL],
      profiles: [NARRATIVE, FAST],
    }))
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    const reason = t('settings:profiles.dirty.gone', { name: 'Heavy reasoning' })
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await within(bar).findByRole('button', { name: reason }, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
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

/** A second link reaches the mounted panel: same node, the first card's draft and open kept. */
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

const agentLabel = (agent: LiveAgentId) => t(`settings:profiles.assignments.agent.${agent}`)

async function rowOf(agent: LiveAgentId) {
  return screen.findByTestId(`assignment-row-${agent}`, {}, WAIT)
}

async function triggerOf(agent: LiveAgentId) {
  return within(await rowOf(agent)).getByRole('button', { name: agentLabel(agent) })
}

async function pick(agent: LiveAgentId, profile: ModelProfile) {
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

/** The warning reads the lore-mgmt profile's model as drafted on its card, before Save. */
export const LoreWarningFollowsTheDraftedModel: Story = {
  beforeEach: seed({
    providers: [LOCAL_TOOLS_OFF],
    assignments: { classifier: FAST.id, 'lore-mgmt': FAST.id },
  }),
  render: () => <PanelHost onCommit={recordCommit} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const warning = t('settings:profiles.assignments.loreToolsOff')
    expect(within(await rowOf('lore-mgmt')).queryByText(warning)).toBeNull()

    const fast = await cardOf(FAST)
    await toggleCard(fast, FAST)
    await expectOpen(fast)
    await userEvent.click(
      within(fast).getByRole('button', {
        name: t('modelPicker.selectedModel', { modelId: 'qwen-b' }),
      }),
    )
    const picker = await screen.findByRole('dialog', { name: t('modelPicker.placeholder') }, WAIT)
    await userEvent.click(within(picker).getByRole('option', { name: /qwen-c/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)

    await waitFor(
      async () => expect(within(await rowOf('lore-mgmt')).getByText(warning)).toBeVisible(),
      WAIT,
    )
    expect(within(await rowOf('classifier')).queryByText(warning)).toBeNull()
    expect(committed).toStrictEqual([])
  },
}

/** A row picked back to its stored profile holds no draft: a later reload shows the new one. */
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

/** Each changed row is its own dirty field: two rows changed, two labels, nothing else. */
export const TwoChangedRowsListTwoLabels: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('classifier', HEAVY)
    await pick('wizard-assist', HEAVY)
    const wizardLabel = t('settings:profiles.assignments.dirty', {
      agent: agentLabel('wizard-assist'),
    })
    await expectBarLists(wizardLabel)
    const classifierLabel = t('settings:profiles.assignments.dirty', {
      agent: agentLabel('classifier'),
    })
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    expect(within(bar).getByRole('status').textContent).toBe(
      `${t('saveBar.unsavedChanges', { count: 2 })} — ${classifierLabel}, ${wizardLabel}`,
    )
  },
}

/** Save reads the store, not the last render: a stored-but-unrendered pick isn't written again. */
export const AssignmentsSaveReadsTheStoreAtSaveTime: Story = {
  beforeEach: seed({ providers: [LOCAL_TOOLS_OFF], assignments: ASSIGNED }),
  render: () => <PanelHost onCommit={recordCommit} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('classifier', HEAVY)
    await pick('wizard-assist', HEAVY)
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const save = within(bar).getByRole('button', { name: SAVE })
    await waitFor(() => expect(save).toBeEnabled(), WAIT)
    void hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL_TOOLS_OFF],
      profiles: [NARRATIVE, FAST, HEAVY],
      assignments: { ...ASSIGNED, 'wizard-assist': HEAVY.id },
    }))
    // Polled in microtasks: the press lands in the first one after the store applies, ahead of the
    // render the apply queues behind it, so Save sees a stored pick its last render never showed.
    await new Promise<void>((resolve, reject) => {
      let polls = 0
      const pressOnceStored = () => {
        if (appSettingsStore.getAppSettings().assignments['wizard-assist'] === HEAVY.id) {
          fireEvent.click(save)
          resolve()
        } else if (++polls > 100) {
          reject(new Error('the re-read never applied'))
        } else {
          queueMicrotask(pressOnceStored)
        }
      }
      queueMicrotask(pressOnceStored)
    })
    await waitFor(
      () =>
        expect(committed).toStrictEqual([
          [{ kind: 'set-assignment', agent: 'classifier', profileId: HEAVY.id }],
        ]),
      WAIT,
    )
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

// ── The tab's immediate writes: fake writers, their log and gate ──────────────────────────

const NEW_ID = 'prof_new'
const COPY_ID = 'prof_copy'

type WriteLog = {
  create: CreateProfileInput[]
  duplicate: { profileId: string; name: string }[]
  delete: string[]
  /** The profile ids each reset was confirmed with. */
  reset: (readonly string[])[]
}

/** `hold` waits for `writeGate.release()`; `fail` rejects as a write that wrote nothing. */
type WriteMode = 'land' | 'hold' | 'fail'

function newWriteGate(): { held: Promise<void>; release: () => void } {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = () => resolve()
  })
  return { held, release }
}

let writeLog: WriteLog = { create: [], duplicate: [], delete: [], reset: [] }
let writeGate = newWriteGate()

/** A write story's first `beforeEach`, ahead of its `seed`: an empty log and a shut gate. */
function resetWrites() {
  writeLog = { create: [], duplicate: [], delete: [], reset: [] }
  writeGate = newWriteGate()
}

/** Lands a fake write in the store, as the real writers' re-read does before they resolve. */
async function restoreWith(
  next: (current: AppSettingsSnapshot) => AppSettingsSnapshot,
): Promise<void> {
  const result = await hydrateAppSettings(async () => next(appSettingsStore.getAppSettings()))
  if (result.status !== 'ok') throw new Error(`The fake write didn't land: ${result.error}`)
}

/** The panel's four writers, faked: each logs its call, then lands, waits or fails per `mode`. */
function profileWriters(mode: WriteMode): ProfilesPanelWriters {
  const settle = async () => {
    if (mode === 'hold') await writeGate.held
    if (mode === 'fail') throw new Error('disk full')
  }
  return {
    createProfile: async (input) => {
      writeLog.create.push(input)
      await settle()
      await restoreWith((current) => ({
        ...current,
        profiles: [...current.profiles, { ...input, id: NEW_ID, kind: 'agent' }],
      }))
      return NEW_ID
    },
    duplicateProfile: async (profileId, { name }) => {
      writeLog.duplicate.push({ profileId, name })
      await settle()
      await restoreWith((current) => {
        const source = current.profiles.find((profile) => profile.id === profileId)
        if (source === undefined) throw new Error(`No profile ${profileId} to copy`)
        return {
          ...current,
          profiles: [...current.profiles, { ...source, id: COPY_ID, kind: 'agent', name }],
        }
      })
      return COPY_ID
    },
    deleteProfile: async (profileId) => {
      writeLog.delete.push(profileId)
      await settle()
      const { assignments } = appSettingsStore.getAppSettings()
      const unsetAgents = AGENT_IDS.filter((agent) => assignments[agent] === profileId)
      await restoreWith((current) => ({
        ...current,
        profiles: current.profiles.filter((profile) => profile.id !== profileId),
        assignments: Object.fromEntries(
          Object.entries(current.assignments).filter(([, id]) => id !== profileId),
        ),
      }))
      return { status: 'deleted', unsetAgents }
    },
    resetProfiles: async ({ profileIds }) => {
      writeLog.reset.push(profileIds)
      await settle()
      await restoreWith((current) => ({
        ...current,
        profiles: [{ id: 'prof_reset_narrative', kind: 'narrative', name: 'Narrative' }],
        assignments: {},
      }))
      return { path: 'no-defaults', sourceType: null }
    },
  }
}

const menuLabelOf = (profile: ModelProfile) =>
  t('settings:profiles.card.menuLabel', { name: profile.name })

/** The card's ⋯, by its name: a Popover on desktop and tablet, a bottom Sheet on phone. */
async function openCardMenu(profile: ModelProfile): Promise<void> {
  const card = await cardOf(profile)
  await userEvent.click(within(card).getByRole('button', { name: menuLabelOf(profile) }))
}

/** A ⋯ entry once shown: the Popover fades in; the phone Sheet rises a tick past the press. */
async function menuEntry(name: string): Promise<HTMLElement> {
  const entry = await screen.findByRole('menuitem', { name }, WAIT)
  await waitFor(() => expect(entry).toBeVisible(), WAIT)
  return entry
}

async function pickCardMenuEntry(profile: ModelProfile, name: string): Promise<void> {
  await openCardMenu(profile)
  await userEvent.click(await menuEntry(name))
}

/** Opens the card and types into its name: the card's draft, and so the tab, goes dirty. */
async function dirtyCardName(profile: ModelProfile): Promise<void> {
  const card = await cardOf(profile)
  await toggleCard(card, profile)
  await expectOpen(card)
  await userEvent.type(within(card).getByRole('textbox', { name: NAME }), ' 2')
  await expectBarLists(
    t('settings:profiles.dirty.field', {
      name: profile.name,
      field: t('settings:profiles.dirty.fields.name'),
    }),
  )
}

// ── + New profile, ⋯ Rename, ⋯ Duplicate ──────────────────────────────────────────────

/** A taken name is refused inline; Create writes once, waits out its write, reveals the card. */
export const NewProfileWritesOnce: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={profileWriters('hold')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await screen.findByRole('button', { name: 'New profile' }, WAIT))
    const dialog = await screen.findByRole('dialog', { name: 'New agent profile' }, WAIT)
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    const create = within(dialog).getByRole('button', { name: 'Create' })
    expect(create).toHaveAttribute('aria-disabled', 'true')

    // Edge whitespace and case don't make a name new.
    await userEvent.type(name, ' fast TASKS ')
    await expect(
      within(dialog).findByText('Another profile has this name.', {}, WAIT),
    ).resolves.toBeVisible()
    expect(create).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(create, { pointerEventsCheck: 0 })
    expect(writeLog.create).toEqual([])

    await userEvent.clear(name)
    await userEvent.type(name, ' Scout ')
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Description' }),
      ' Quick checks ',
    )
    await waitFor(() => expect(create).not.toHaveAttribute('aria-disabled', 'true'), WAIT)
    // The second press lands while the first write runs.
    await userEvent.click(create)
    await userEvent.click(create, { pointerEventsCheck: 0 })
    await waitFor(
      () => expect(writeLog.create).toEqual([{ name: 'Scout', description: 'Quick checks' }]),
      WAIT,
    )
    expect(create).toHaveAttribute('aria-busy', 'true')
    expect(create).toHaveAttribute('aria-disabled', 'true')

    writeGate.release()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: 'New agent profile' })).toBeNull(),
      WAIT,
    )
    expect(writeLog.create).toHaveLength(1)
    const card = await screen.findByTestId(`profile-card-${NEW_ID}`, {}, WAIT)
    await expectOpen(card)
    expect(within(card).getByRole('textbox', { name: NAME })).toHaveValue('Scout')
    // Revealed as a landing is: the pane scrolled to the card, its picker shown and unset.
    await expectScrolledTo(`profile-anchor-${NEW_ID}`)
    expect(within(card).getByRole('button', { name: 'No model selected' })).toBeVisible()
  },
}

/** The user scrolls on while the new card has still to show: it opens, and the pane stays put. */
export const ScrollingOnEndsAReveal: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={{ createProfile: async () => NEW_ID }} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await screen.findByRole('button', { name: 'New profile' }, WAIT))
    const dialog = await screen.findByRole('dialog', { name: 'New agent profile' }, WAIT)
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Scout')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: 'New agent profile' })).toBeNull(),
      WAIT,
    )
    await twoFrames()

    fireEvent.wheel(document.body)
    await restoreWith((current) => ({
      ...current,
      profiles: [...current.profiles, { id: NEW_ID, kind: 'agent', name: 'Scout' }],
    }))

    await expectOpen(await screen.findByTestId(`profile-card-${NEW_ID}`, {}, WAIT))
    await twoFrames()
    expect(scrolled).toEqual([])
  },
}

/** A create that wrote nothing keeps the dialog and what was typed, for a retry. */
export const NewProfileFailureKeepsTheDialog: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={profileWriters('fail')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await screen.findByRole('button', { name: 'New profile' }, WAIT))
    const dialog = await screen.findByRole('dialog', { name: 'New agent profile' }, WAIT)
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Scout')
    const create = within(dialog).getByRole('button', { name: 'Create' })
    await userEvent.click(create)
    await waitFor(() => expect(writeLog.create).toEqual([{ name: 'Scout' }]), WAIT)
    await waitFor(() => expect(create).not.toHaveAttribute('aria-busy', 'true'), WAIT)
    expect(create).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('dialog', { name: 'New agent profile' })).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Scout')
    expect(screen.queryByTestId(`profile-card-${NEW_ID}`)).toBeNull()
  },
}

/** Enter pressed again in the name field while the create runs writes nothing more. */
export const NewProfileEnterTwiceWritesOnce: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={profileWriters('hold')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await screen.findByRole('button', { name: 'New profile' }, WAIT))
    const dialog = await screen.findByRole('dialog', { name: 'New agent profile' }, WAIT)
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    await userEvent.type(name, 'Scout')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(writeLog.create).toEqual([{ name: 'Scout' }]), WAIT)
    await userEvent.keyboard('{Enter}')
    // Long enough for a second create that wrongly ran to have logged its call.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(writeLog.create).toHaveLength(1)

    writeGate.release()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: 'New agent profile' })).toBeNull(),
      WAIT,
    )
    expect(writeLog.create).toHaveLength(1)
  },
}

/** `⋯ Rename` opens the collapsed card with its name field focused, and the field keeps it. */
export const RenameFocusesTheName: Story = {
  beforeEach: seed(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const fast = await cardOf(FAST)
    await expectCollapsed(fast)
    await pickCardMenuEntry(FAST, 'Rename')
    await expectOpen(fast)
    await waitFor(
      () => expect(within(fast).getByRole('textbox', { name: NAME })).toHaveFocus(),
      WAIT,
    )
    // The closed menu hands focus back to its trigger a tick later; the field must keep it.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(within(fast).getByRole('textbox', { name: NAME })).toHaveFocus()
  },
}

/** Duplicate copies the saved profile, so a dirty card holds it off with its reason. */
export const DuplicateWaitsForACleanCard: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(FAST)
    await openCardMenu(FAST)
    const duplicate = await menuEntry("Duplicate, Save or discard this profile's changes first.")
    expect(duplicate).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(duplicate, { pointerEventsCheck: 0 })
    expect(writeLog.duplicate).toEqual([])
  },
}

const FAST_COPY_TAKEN: ModelProfile = {
  id: 'prof_fast_copy',
  kind: 'agent',
  name: 'fast tasks (copy)',
}

/** The copy's name counts up past a taken one, case aside; the entry waits out its write. */
export const DuplicateWritesOnce: Story = {
  beforeEach: [resetWrites, seed({ profiles: [NARRATIVE, FAST, HEAVY, FAST_COPY_TAKEN] })],
  render: () => <PanelHost writers={profileWriters('hold')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pickCardMenuEntry(FAST, 'Duplicate')
    await waitFor(
      () =>
        expect(writeLog.duplicate).toEqual([{ profileId: FAST.id, name: 'Fast tasks (copy 2)' }]),
      WAIT,
    )
    // While the copy runs, its entry is off.
    await openCardMenu(FAST)
    const duplicate = await menuEntry('Duplicate')
    expect(duplicate).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(duplicate, { pointerEventsCheck: 0 })
    expect(writeLog.duplicate).toHaveLength(1)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)

    writeGate.release()
    const copy = await screen.findByTestId(`profile-card-${COPY_ID}`, {}, WAIT)
    await expectOpen(copy)
    expect(within(copy).getByRole('textbox', { name: NAME })).toHaveValue('Fast tasks (copy 2)')
    await expectScrolledTo(`profile-anchor-${COPY_ID}`)
  },
}

/** The toasts shown from now on, as `[severity, message]`. */
function watchToasts(): () => [string, string][] {
  toastStore.__reset()
  let shown: ToastItem[] = []
  toastStore.subscribe((next) => {
    shown = next
  })
  return () => shown.map((item) => [item.severity, item.message])
}

async function createScout(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: 'New profile' }, WAIT))
  const dialog = await screen.findByRole('dialog', { name: 'New agent profile' }, WAIT)
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Scout')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(writeLog.create).toEqual([{ name: 'Scout' }]), WAIT)
  return dialog
}

async function expectNameRefused(dialog: HTMLElement, toasts: () => [string, string][]) {
  await expect(
    within(dialog).findByText('Another profile has this name.', {}, WAIT),
  ).resolves.toBeVisible()
  const create = within(dialog).getByRole('button', { name: 'Create' })
  await waitFor(() => expect(create).not.toHaveAttribute('aria-busy', 'true'), WAIT)
  expect(create).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('dialog', { name: 'New agent profile' })).toBeInTheDocument()
  expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Scout')
  expect(screen.queryByTestId(`profile-card-${NEW_ID}`)).toBeNull()
  // The name field says it; no toast repeats it.
  expect(toasts()).toEqual([])
}

const refusingCreate =
  (reRead: boolean): ProfilesPanelWriters['createProfile'] =>
  async (input) => {
    writeLog.create.push(input)
    if (reRead) {
      await restoreWith((current) => ({ ...current, profiles: [...current.profiles, SCOUT] }))
    }
    throw new ProfileNameTakenError([input.name])
  }

/** A create the write refuses for a name taken since: the dialog shows it taken and stays. */
export const NewProfileNameTakenAtWrite: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => (
    <PanelHost writers={{ ...profileWriters('land'), createProfile: refusingCreate(true) }} />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    await expectNameRefused(await createScout(), toasts)
  },
}

/** The refusal shows even when the store couldn't re-read the profile that took the name. */
export const NewProfileNameTakenWithoutAReRead: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => (
    <PanelHost writers={{ ...profileWriters('land'), createProfile: refusingCreate(false) }} />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const dialog = await createScout()
    await expectNameRefused(dialog, toasts)
    // A name of its own clears the refusal.
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    await userEvent.type(name, ' 2')
    await waitFor(
      () => expect(within(dialog).queryByText('Another profile has this name.')).toBeNull(),
      WAIT,
    )
  },
}

const staleCreate: ProfilesPanelWriters['createProfile'] = async (input) => {
  writeLog.create.push(input)
  throw new AppSettingsStaleStoreError()
}

/** A create that landed but whose re-read failed closes: the stale toast says so; no card opens. */
export const NewProfileLandedStaleCloses: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={{ ...profileWriters('land'), createProfile: staleCreate }} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    await createScout()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: 'New agent profile' })).toBeNull(),
      WAIT,
    )
    expect(toasts()).toEqual([['warning', t('settings:save.stale')]])
    expect(screen.queryByTestId(`profile-card-${NEW_ID}`)).toBeNull()
  },
}

const FAST_COPY_LATE: ModelProfile = {
  id: 'prof_fast_copy_late',
  kind: 'agent',
  name: 'fast tasks (copy)',
}

/** A copy the write refuses for a name taken since: its toast says why, and no card opens. */
export const DuplicateNameTakenAtWrite: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        duplicateProfile: async (profileId, { name }) => {
          writeLog.duplicate.push({ profileId, name })
          await restoreWith((current) => ({
            ...current,
            profiles: [...current.profiles, FAST_COPY_LATE],
          }))
          throw new ProfileNameTakenError([name])
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    await pickCardMenuEntry(FAST, 'Duplicate')
    await waitFor(
      () =>
        expect(toasts()).toEqual([
          [
            'error',
            "Couldn't duplicate the profile. Another profile has the name Fast tasks (copy).",
          ],
        ]),
      WAIT,
    )
    expect(writeLog.duplicate).toEqual([{ profileId: FAST.id, name: 'Fast tasks (copy)' }])
    expect(screen.queryByTestId(`profile-card-${COPY_ID}`)).toBeNull()
  },
}

// ── ⋯ Delete ───────────────────────────────────────────────────────────────────────────────

/**
 * The confirm names the agents it unsets and the unsaved picks it drops, and waits out its write;
 * once landed, the card's draft and the drafted row naming it go, and the tab is clean.
 */
export const DeleteNamesItsAgentsAndWaits: Story = {
  beforeEach: [
    resetWrites,
    seed({
      assignments: { classifier: FAST.id, suggestion: HEAVY.id, 'wizard-assist': FAST.id },
    }),
  ],
  render: () => <PanelHost writers={profileWriters('hold')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(HEAVY)
    await pick('wizard-assist', HEAVY)
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('wizard-assist') }),
    )

    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    // Suggestion is stored on the profile; Wizard assist only in the unsaved draft.
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Unsets the assignment of Suggestion. It shows No profile assigned until you pick another profile.',
      ),
    )
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Your unsaved pick for Wizard assist is dropped. It goes back to Fast tasks.',
      ),
    )
    await expect(dialog).not.toHaveAccessibleDescription(expect.stringContaining('assignments of'))
    await expect(dialog).not.toHaveAccessibleDescription(expect.stringContaining('Classifier'))
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining("This can't be undone."),
    )

    // A second press, Cancel and Escape all wait for the write.
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Delete profile' })
    await userEvent.click(confirm)
    await userEvent.click(confirm, { pointerEventsCheck: 0 })
    await waitFor(() => expect(writeLog.delete).toEqual([HEAVY.id]), WAIT)
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    for (const button of [cancel, confirm]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
    }
    await userEvent.click(cancel, { pointerEventsCheck: 0 })
    await userEvent.keyboard('{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(writeLog.delete).toHaveLength(1)

    writeGate.release()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    // The drafted row reads its stored profile again; the stored one the delete unset reads unset.
    await waitFor(
      async () => expect(await triggerOf('wizard-assist')).toHaveTextContent('Fast tasks'),
      WAIT,
    )
    expect(await triggerOf('suggestion')).toHaveTextContent('⚠ No profile assigned')
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
  },
}

/** A row drafted onto the profile with nothing stored goes back to No profile assigned. */
export const DeleteDraftOnlyRowWithNothingStored: Story = {
  beforeEach: [resetWrites, seed({ assignments: { classifier: FAST.id } })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('lore-mgmt', HEAVY)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Your unsaved pick for Lore management is dropped. It goes back to No profile assigned.',
      ),
    )
    await expect(dialog).not.toHaveAccessibleDescription(expect.stringContaining('Unsets'))
    await expect(dialog).not.toHaveAccessibleDescription(
      expect.stringContaining('No agent on this tab uses this profile.'),
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(writeLog.delete).toEqual([HEAVY.id])
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    await waitFor(
      async () => expect(await triggerOf('lore-mgmt')).toHaveTextContent('⚠ No profile assigned'),
      WAIT,
    )
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
  },
}

/** A stored row drafted onto another profile is still unset in the store, and its pick stays. */
export const DeleteNamesAStoredRowWhoseDraftStays: Story = {
  beforeEach: [resetWrites, seed({ assignments: { suggestion: HEAVY.id } })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('suggestion', FAST)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Unsets the assignment of Suggestion. It shows No profile assigned until you pick another profile.',
      ),
    )
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining('Your unsaved pick for Suggestion, Fast tasks, stays.'),
    )
    await expect(dialog).not.toHaveAccessibleDescription(
      expect.stringContaining('No agent on this tab uses this profile.'),
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(writeLog.delete).toEqual([HEAVY.id])
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    // The pick stays, now differing from the unset store, so the tab still has it to save.
    expect(await triggerOf('suggestion')).toHaveTextContent('Fast tasks')
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('suggestion') }),
    )
  },
}

/** Phone: the ⋯ is a bottom Sheet, and the confirm opens once it has gone, not under it. */
export const DeleteOpensOnceThePhoneMenuCloses: Story = {
  globals: PHONE,
  beforeEach: [resetWrites, seed({ assignments: { suggestion: HEAVY.id } })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('phone', WAIT)
    await openCardMenu(HEAVY)
    await userEvent.click(await menuEntry('Delete'))
    // opensSheet: the press is held until the menu's Sheet finishes its exit.
    expect(screen.queryByRole('alertdialog')).toBeNull()
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Unsets the assignment of Suggestion. It shows No profile assigned until you pick another profile.',
      ),
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    expect(writeLog.delete).toEqual([HEAVY.id])
  },
}

/**
 * A delete that landed but whose re-read failed: the store still shows the profile, yet the
 * confirm closes as landed, the card's draft goes, and the stale toast says so.
 */
export const DeleteLandedStaleCloses: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        deleteProfile: async (profileId) => {
          writeLog.delete.push(profileId)
          throw new AppSettingsStaleStoreError()
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(HEAVY)
    const toasts = watchToasts()
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toasts()).toEqual([['warning', t('settings:save.stale')]])
    expect(writeLog.delete).toEqual([HEAVY.id])
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
    expect(
      within(await cardOf(HEAVY)).getByRole('textbox', { name: NAME, hidden: true }),
    ).toHaveValue('Heavy reasoning')
  },
}

/** A delete the writer found already gone (`missing`) closes as landed. */
export const DeleteOfAMissingProfileCloses: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        deleteProfile: async (profileId) => {
          writeLog.delete.push(profileId)
          return { status: 'missing' }
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(writeLog.delete).toEqual([HEAVY.id])
  },
}

/** A delete that wrote nothing: the inline line shows, and Delete and Cancel stay live. */
export const DeleteFailureStaysOpen: Story = {
  beforeEach: [resetWrites, seed()],
  render: () => <PanelHost writers={profileWriters('fail')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining('No agent on this tab uses this profile.'),
    )
    // The lines read apart, not run together, and each is its own element, as E2E finds them.
    await expect(dialog).toHaveAccessibleDescription(/profile\.\s+This can't be undone\./)
    expect(within(dialog).getByText('No agent on this tab uses this profile.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('alert')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await expect(within(dialog).findByRole('alert', {}, WAIT)).resolves.toHaveTextContent(
      "Couldn't delete the profile.",
    )
    expect(within(dialog).getByRole('button', { name: 'Delete profile' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByTestId(`profile-card-${HEAVY.id}`)).toBeInTheDocument()
    expect(writeLog.delete).toEqual([HEAVY.id])
  },
}

const confirmedDeletes: { profileId: string; liveAgents: readonly LiveAgentId[] }[] = []

/** A delete the write refuses for an assignment made since: it says so, over the new impact. */
export const DeleteRefusedOnAChangedImpact: Story = {
  beforeEach: [
    resetWrites,
    () => {
      confirmedDeletes.length = 0
    },
    seed({ assignments: { suggestion: HEAVY.id } }),
  ],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        deleteProfile: async (profileId, { liveAgents }) => {
          confirmedDeletes.push({ profileId, liveAgents })
          await restoreWith((current) => ({
            ...current,
            assignments: { ...current.assignments, classifier: HEAVY.id },
          }))
          throw new AppSettingsStaleViewError('the live agents assigned to the profile')
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(
        'Unsets the assignment of Suggestion. It shows No profile assigned until you pick another profile.',
      ),
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    const alert = await within(dialog).findByRole('alert', {}, WAIT)
    expect(alert).toHaveTextContent(t('settings:profiles.delete.refused'))
    expect(alert).not.toHaveTextContent(t('settings:profiles.delete.failed'))
    await waitFor(
      () =>
        expect(dialog).toHaveAccessibleDescription(
          expect.stringContaining(
            'Unsets the assignments of Classifier, Suggestion. They show No profile assigned until you pick another profile.',
          ),
        ),
      WAIT,
    )
    expect(confirmedDeletes).toEqual([{ profileId: HEAVY.id, liveAgents: ['suggestion'] }])
    expect(within(dialog).getByRole('button', { name: 'Delete profile' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByTestId(`profile-card-${HEAVY.id}`)).toBeInTheDocument()
  },
}

/** Refused since another surface deleted the profile first: done, so it closes as a delete does. */
export const DeleteAlreadyMadeElsewhereClosesAsDone: Story = {
  beforeEach: [resetWrites, seed({ assignments: { suggestion: HEAVY.id } })],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        deleteProfile: async (profileId) => {
          writeLog.delete.push(profileId)
          await restoreWith((current) => ({
            ...current,
            profiles: current.profiles.filter((profile) => profile.id !== profileId),
            assignments: {},
          }))
          throw new AppSettingsStaleViewError('the live agents assigned to the profile')
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(HEAVY)
    await pick('wizard-assist', HEAVY)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(writeLog.delete).toEqual([HEAVY.id])
    // The card's draft and the drafted row naming the profile went with it: nothing to save.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

/** A refusal whose store re-read failed can't show why, so it reads as the failure it is. */
export const DeleteRefusalWithoutAReReadFails: Story = {
  beforeEach: [resetWrites, seed({ assignments: { suggestion: HEAVY.id } })],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        deleteProfile: async (profileId) => {
          writeLog.delete.push(profileId)
          throw new AppSettingsStaleViewError('the live agents assigned to the profile', {
            storeReloaded: false,
          })
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pickCardMenuEntry(HEAVY, 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Heavy reasoning?' }, WAIT)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }))
    const alert = await within(dialog).findByRole('alert', {}, WAIT)
    expect(alert).toHaveTextContent(t('settings:profiles.delete.failed'))
    expect(alert).not.toHaveTextContent(t('settings:profiles.delete.refused'))
    expect(writeLog.delete).toEqual([HEAVY.id])
  },
}

// ── Reset to defaults ────────────────────────────────────────────────────────────

const CLAUDE_LISTED: ProviderInstance = {
  ...ANTHROPIC_NO_KEY,
  cachedAt: 1_700_000_000_000,
  cachedModels: [{ id: 'not-a-default-model', listed: true }],
}

// `seed()` stores three profiles: Narrative, Fast tasks and Heavy reasoning.
const RESET_COPY = {
  discarded: 'Your 3 current profiles will be discarded.',
  replaced: 'All current assignments will be replaced.',
  source: 'The new defaults come from Anthropic.',
  seedsWithoutModel: "Profiles whose model Anthropic doesn't list will start with no model.",
  noDefaults:
    "OpenAI-compatible has no recommended defaults — reset will clear all agent profiles and assignments. You'll need to configure manually after reset.",
  noDefaultProvider:
    "No default provider is set, so there are no recommended defaults — reset will clear all agent profiles and assignments. You'll need to configure manually after reset.",
  narrativeStartsOver: 'The narrative profile starts over, with no model and no settings.',
  dirtyReason: 'Save or discard your changes on this tab first.',
  failed: "Couldn't reset the profiles.",
}

async function openResetDialog(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }, WAIT))
  return screen.findByRole('alertdialog', { name: 'Reset Profiles to defaults?' }, WAIT)
}

async function expectBody(dialog: HTMLElement, shown: string[], absent: string[] = []) {
  for (const line of shown) {
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(line))
  }
  for (const line of absent) {
    await expect(dialog).not.toHaveAccessibleDescription(expect.stringContaining(line))
  }
}

/** OpenAI-compatible has no entry: the no-defaults copy, the narrative profile starting over. */
export const ResetCopyForATypeWithoutDefaults: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(
      dialog,
      [RESET_COPY.discarded, RESET_COPY.noDefaults, RESET_COPY.narrativeStartsOver],
      [RESET_COPY.replaced],
    )
    // The lines read apart, not run together, and each is its own element.
    await expect(dialog).toHaveAccessibleDescription(/discarded\.\s+OpenAI-compatible has/)
    expect(within(dialog).getByText(RESET_COPY.discarded)).toBeInTheDocument()
  },
}

/** No default provider: the no-default-provider copy. */
export const ResetCopyWithNoDefaultProvider: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: null })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(
      dialog,
      [RESET_COPY.discarded, RESET_COPY.noDefaultProvider, RESET_COPY.narrativeStartsOver],
      [RESET_COPY.noDefaults, RESET_COPY.replaced],
    )
  },
}

/** A fetched list that lacks the entry's models: the seed-without-a-model line (R25). */
export const ResetCopySeedsWithoutAModel: Story = {
  beforeEach: [
    resetWrites,
    seed({ providers: [LOCAL, CLAUDE_LISTED], defaultProviderId: CLAUDE_LISTED.id }),
  ],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(dialog, [
      RESET_COPY.discarded,
      RESET_COPY.replaced,
      RESET_COPY.source,
      RESET_COPY.seedsWithoutModel,
    ])
  },
}

/** An empty cache is unknown, not wrong: the defaults seed as written, so no line (R25). */
export const ResetCopyWithoutAFetchedList: Story = {
  beforeEach: [
    resetWrites,
    seed({ providers: [LOCAL, ANTHROPIC_NO_KEY], defaultProviderId: ANTHROPIC_NO_KEY.id }),
  ],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(
      dialog,
      [RESET_COPY.discarded, RESET_COPY.replaced, RESET_COPY.source],
      [RESET_COPY.seedsWithoutModel],
    )
  },
}

/** A catalog refresh landing while the confirm is open updates its copy without reopening it. */
export const ResetCopyFollowsTheCatalogWhileOpen: Story = {
  beforeEach: [
    resetWrites,
    seed({ providers: [LOCAL, ANTHROPIC_NO_KEY], defaultProviderId: ANTHROPIC_NO_KEY.id }),
  ],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(dialog, [RESET_COPY.source], [RESET_COPY.seedsWithoutModel])

    await restoreWith((current) => ({ ...current, providers: [LOCAL, CLAUDE_LISTED] }))
    await waitFor(
      () =>
        expect(dialog).toHaveAccessibleDescription(
          expect.stringContaining(RESET_COPY.seedsWithoutModel),
        ),
      WAIT,
    )
  },
}

/** A failed reset thaws the copy: a refresh before the retry is what the retry would write. */
export const ResetCopyFollowsTheCatalogAfterAFailure: Story = {
  beforeEach: [
    resetWrites,
    seed({ providers: [LOCAL, ANTHROPIC_NO_KEY], defaultProviderId: ANTHROPIC_NO_KEY.id }),
  ],
  render: () => <PanelHost writers={profileWriters('fail')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    await expect(within(dialog).findByRole('alert', {}, WAIT)).resolves.toHaveTextContent(
      RESET_COPY.failed,
    )
    await expectBody(dialog, [RESET_COPY.source], [RESET_COPY.seedsWithoutModel])

    await restoreWith((current) => ({ ...current, providers: [LOCAL, CLAUDE_LISTED] }))
    await waitFor(
      () =>
        expect(dialog).toHaveAccessibleDescription(
          expect.stringContaining(RESET_COPY.seedsWithoutModel),
        ),
      WAIT,
    )
    expect(within(dialog).getByRole('alert')).toHaveTextContent(RESET_COPY.failed)
  },
}

/** A reset replaces every profile a draft edits, so a dirty tab holds it off with its reason. */
export const ResetWaitsForACleanTab: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await dirtyCardName(FAST)
    const reset = screen.getByRole('button', { name: 'Reset to defaults' })
    await waitFor(() => expect(reset).toHaveAttribute('aria-disabled', 'true'), WAIT)
    expect(reset.closest('[title]')).toHaveAttribute('title', RESET_COPY.dirtyReason)
    await userEvent.click(reset, { pointerEventsCheck: 0 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(writeLog.reset).toEqual([])
  },
}

/** `Reset Profiles` waits out its write: one press writes once, and Escape can't leave. */
export const ResetWritesOnce: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => <PanelHost writers={profileWriters('hold')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Reset Profiles' })
    await userEvent.click(confirm)
    await userEvent.click(confirm, { pointerEventsCheck: 0 })
    await waitFor(() => expect(writeLog.reset).toEqual([[NARRATIVE.id, FAST.id, HEAVY.id]]), WAIT)
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    for (const button of [cancel, confirm]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
    }
    await userEvent.keyboard('{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(writeLog.reset).toHaveLength(1)

    writeGate.release()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${FAST.id}`)).toBeNull(), WAIT)
  },
}

/** A reset that wrote nothing: the inline line shows, and both buttons stay live. */
export const ResetFailureStaysOpen: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => <PanelHost writers={profileWriters('fail')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    expect(within(dialog).queryByRole('alert')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    await expect(within(dialog).findByRole('alert', {}, WAIT)).resolves.toHaveTextContent(
      RESET_COPY.failed,
    )
    expect(within(dialog).getByRole('button', { name: 'Reset Profiles' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByTestId(`profile-card-${FAST.id}`)).toBeInTheDocument()
    expect(writeLog.reset).toHaveLength(1)
  },
}

const LATE_PROFILE: ModelProfile = { id: 'prof_late', kind: 'agent', name: 'Late' }

/** A reset the write refuses for a profile the count missed: it says so, over the redone count. */
export const ResetRefusedOnAChangedDiscardSet: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        resetProfiles: async ({ profileIds }) => {
          writeLog.reset.push(profileIds)
          await restoreWith((current) => ({
            ...current,
            profiles: [...current.profiles, LATE_PROFILE],
          }))
          throw new AppSettingsStaleViewError('the profiles the reset discards')
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(dialog, [RESET_COPY.discarded])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    const alert = await within(dialog).findByRole('alert', {}, WAIT)
    expect(alert).toHaveTextContent(t('settings:profiles.reset.refused'))
    expect(alert).not.toHaveTextContent(RESET_COPY.failed)
    await waitFor(
      () =>
        expectBody(dialog, ['Your 4 current profiles will be discarded.'], [RESET_COPY.discarded]),
      WAIT,
    )
    expect(writeLog.reset).toEqual([[NARRATIVE.id, FAST.id, HEAVY.id]])
    expect(within(dialog).getByRole('button', { name: 'Reset Profiles' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  },
}

/** A reset refused because its default provider left the row: the refusal, over the new copy. */
export const ResetRefusedWhenTheDefaultProviderLeft: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        resetProfiles: async ({ profileIds }) => {
          writeLog.reset.push(profileIds)
          await restoreWith((current) => ({ ...current, providers: [], defaultProviderId: null }))
          throw new AppSettingsStaleReferenceError({ providerIds: [LOCAL.id] })
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await expectBody(dialog, [RESET_COPY.noDefaults], [RESET_COPY.noDefaultProvider])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    const alert = await within(dialog).findByRole('alert', {}, WAIT)
    expect(alert).toHaveTextContent(t('settings:profiles.reset.refused'))
    await waitFor(
      () => expectBody(dialog, [RESET_COPY.noDefaultProvider], [RESET_COPY.noDefaults]),
      WAIT,
    )
  },
}

/** A refused reset whose store re-read failed can't show why, so it reads as a failure. */
export const ResetRefusalWithoutAReReadFails: Story = {
  beforeEach: [resetWrites, seed({ defaultProviderId: LOCAL.id })],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        resetProfiles: async ({ profileIds }) => {
          writeLog.reset.push(profileIds)
          throw new AppSettingsStaleViewError('the profiles the reset discards', {
            storeReloaded: false,
          })
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openResetDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    const alert = await within(dialog).findByRole('alert', {}, WAIT)
    expect(alert).toHaveTextContent(RESET_COPY.failed)
    expect(alert).not.toHaveTextContent(t('settings:profiles.reset.refused'))
    expect(writeLog.reset).toHaveLength(1)
  },
}

/** A held row the store came to match is clean, so Reset is open; the landed reset clears it. */
export const ResetLeavesTheTabClean: Story = {
  beforeEach: [
    resetWrites,
    seed({ assignments: { 'wizard-assist': FAST.id }, defaultProviderId: LOCAL.id }),
  ],
  render: () => <PanelHost writers={profileWriters('land')} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pick('wizard-assist', HEAVY)
    await expectBarLists(
      t('settings:profiles.assignments.dirty', { agent: agentLabel('wizard-assist') }),
    )
    // Another write stores the same pick: the held row now matches the store, so it is clean.
    await restoreWith((current) => ({
      ...current,
      assignments: { ...current.assignments, 'wizard-assist': HEAVY.id },
    }))
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)

    const dialog = await openResetDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    // A section publishes its dirty fields in an effect; give a held row time to show.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

/**
 * A reset that landed but whose re-read failed closes, and its held rows go: once the store
 * catches up, none of them names a profile the reset removed.
 */
export const ResetLandedStaleCloses: Story = {
  beforeEach: [
    resetWrites,
    seed({ assignments: { 'wizard-assist': FAST.id }, defaultProviderId: LOCAL.id }),
  ],
  render: () => (
    <PanelHost
      writers={{
        ...profileWriters('land'),
        resetProfiles: async ({ profileIds }) => {
          writeLog.reset.push(profileIds)
          throw new AppSettingsStaleStoreError()
        },
      }}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    // A held row the store matches is clean, so Reset is open with a draft held.
    await pick('wizard-assist', HEAVY)
    await restoreWith((current) => ({
      ...current,
      assignments: { ...current.assignments, 'wizard-assist': HEAVY.id },
    }))
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)

    const toasts = watchToasts()
    const dialog = await openResetDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Profiles' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(toasts()).toEqual([['warning', t('settings:save.stale')]])

    // A later re-read shows what the reset wrote.
    await restoreWith((current) => ({
      ...current,
      profiles: [{ id: 'prof_reset_narrative', kind: 'narrative', name: 'Narrative' }],
      assignments: {},
    }))
    await waitFor(() => expect(screen.queryByTestId(`profile-card-${HEAVY.id}`)).toBeNull(), WAIT)
    // A section publishes its dirty fields in an effect; give a held row time to show.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}
