import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { DeleteProviderResult, ProviderDeletionInspection } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

import { providerFieldLabel } from './provider-card-reasons'
import { ProvidersPanel } from './providers-panel'
import { AppSettingsSaveSessionProvider } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'
import type { SettingsLink } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import type { ProviderDeletionWriters } from './use-provider-delete'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const CARD_ID = `provider-card-${LOCAL.id}`
const EDITED_NAME = `${LOCAL.displayName} 2`
const NAME_LABEL = providerFieldLabel('displayName', LOCAL.displayName)
const HEADER_LABEL = t('settings:providers.card.headerLabel', {
  name: LOCAL.displayName,
  type: t('settings:providers.types.openai-compatible'),
})
const BLANK_NAME_REASON = t('settings:providers.panel.fault', {
  name: LOCAL.displayName,
  reason: t('settings:providers.draft.faults.blankName'),
})
// The label carries the platform's shortcut hint after the word.
const SAVE = new RegExp(`^${t('saveBar.save')}`)
const SIMULATE_ADD_LINK = 'Simulate an add link'
const ADD_LINK: SettingsLink = { tab: 'providers', request: { kind: 'add-provider' } }
const NO_LINK_REQUEST: SettingsLinkRequest = {
  seq: 0,
  link: { tab: null, request: null },
}

const seed =
  (providers: ProviderInstance[], defaultProviderId: string | null = null) =>
  async () => {
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers,
      defaultProviderId,
    }))
  }

const noCommit = async () => {}

/** The tab as the route hosts it: one session, the panel in a scroller, the bar below. */
function PanelHost({ deletion }: { deletion?: ProviderDeletionWriters }) {
  const [linkRequest, setLinkRequest] = useState(NO_LINK_REQUEST)
  return (
    <AppSettingsSaveSessionProvider onCommit={noCommit}>
      <View style={{ height: 640 }}>
        <TierMark />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => setLinkRequest((current) => ({ seq: current.seq + 1, link: ADD_LINK }))}
        >
          <Text>{SIMULATE_ADD_LINK}</Text>
        </Button>
        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-4 p-4"
          keyboardShouldPersistTaps="handled"
        >
          <ProvidersPanel linkRequest={linkRequest} active deletion={deletion} />
        </ScrollView>
        <AppSettingsSaveBar enabled />
      </View>
    </AppSettingsSaveSessionProvider>
  )
}

const meta: Meta<typeof ProvidersPanel> = {
  title: 'Compounds/AppSettings/ProvidersPanel',
  component: ProvidersPanel,
  parameters: { layout: 'fullscreen' },
  render: () => <PanelHost />,
}

export default meta
type Story = StoryObj<typeof ProvidersPanel>

/** The header is the card's AccordionTrigger, named by the stored name and type. */
async function toggleCard(card: HTMLElement) {
  await userEvent.click(within(card).getByRole('button', { name: HEADER_LABEL }))
}

async function editName(card: HTMLElement): Promise<HTMLElement> {
  await toggleCard(card)
  const field = await within(card).findByDisplayValue(LOCAL.displayName, {}, WAIT)
  await userEvent.type(field, ' 2')
  await waitFor(() => expect(field).toHaveValue(EDITED_NAME), WAIT)
  return field
}

async function expectBarLists(label: string) {
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  await waitFor(() => expect(within(bar).getByRole('status')).toHaveTextContent(label), WAIT)
}

/** A collapsed body either unmounts or hides; either way the field isn't shown. */
async function expectFieldHidden(card: HTMLElement, value: string) {
  await waitFor(() => {
    const field = within(card).queryByDisplayValue(value)
    if (field !== null) expect(field).not.toBeVisible()
  }, WAIT)
}

async function draftSurvivesCollapse() {
  const card = await screen.findByTestId(CARD_ID, {}, WAIT)
  await editName(card)
  await toggleCard(card)
  await expectFieldHidden(card, EDITED_NAME)
  await expectBarLists(NAME_LABEL)
  await toggleCard(card)
  await waitFor(() => expect(within(card).getByDisplayValue(EDITED_NAME)).toBeVisible(), WAIT)
}

/** No provider: the empty state, with the add button above it. */
export const Empty: Story = {
  beforeEach: seed([]),
  play: async () => {
    await expect(
      screen.findByText(t('settings:providers.panel.empty'), {}, WAIT),
    ).resolves.toBeVisible()
    expect(screen.getByRole('button', { name: t('settings:providers.add.button') })).toBeVisible()
    expect(screen.queryByTestId(CARD_ID)).toBeNull()
  },
}

/** A card edit rides the tab's session: the bar lists the field under the provider's name. */
export const DirtyCardListsItsField: Story = {
  beforeEach: seed([LOCAL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await screen.findByTestId(CARD_ID, {}, WAIT)
    expect(screen.queryByTestId('save-bar')).toBeNull()
    await editName(card)
    await expectBarLists(NAME_LABEL)
  },
}

/** An invalid card draft: the bar names the card in its notice and holds Save disabled. */
export const InvalidCardDisablesSave: Story = {
  beforeEach: seed([LOCAL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await screen.findByTestId(CARD_ID, {}, WAIT)
    await toggleCard(card)
    const field = await within(card).findByDisplayValue(LOCAL.displayName, {}, WAIT)
    await userEvent.clear(field)
    await waitFor(() => expect(field).toHaveValue(''), WAIT)

    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    const notice = await within(bar).findByRole('button', { name: BLANK_NAME_REASON }, WAIT)
    await userEvent.click(notice)
    const note = await screen.findByRole('dialog', { name: t('saveBar.note') }, WAIT)
    expect(note).toHaveTextContent(BLANK_NAME_REASON)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
    expect(within(bar).getByRole('button', { name: t('saveBar.discard') })).not.toBeDisabled()
  },
}

/** The draft lives above the card: collapsing the card and opening it again keeps the edit. */
export const DraftSurvivesCollapse: Story = {
  beforeEach: seed([LOCAL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await draftSurvivesCollapse()
  },
}

export const DraftSurvivesCollapsePhone: Story = {
  globals: PHONE,
  beforeEach: seed([LOCAL]),
  play: async () => {
    await waitForTier('phone', WAIT)
    await draftSurvivesCollapse()
  },
}

/** An `add=1` link on the shown, dirty tab opens the picker and leaves the draft alone. */
export const AddLinkWhileDirtyKeepsTheDraft: Story = {
  beforeEach: seed([LOCAL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await screen.findByTestId(CARD_ID, {}, WAIT)
    const field = await editName(card)
    expect(screen.queryByRole('menuitem')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: SIMULATE_ADD_LINK }))
    const first = await screen.findByRole(
      'menuitem',
      { name: t('settings:providers.types.anthropic') },
      WAIT,
    )
    await waitFor(() => expect(first).toBeVisible(), WAIT)
    expect(field).toHaveValue(EDITED_NAME)
    await expectBarLists(NAME_LABEL)
  },
}

const SPARE: ProviderInstance = {
  id: 'prov_spare',
  type: 'openai-compatible',
  displayName: 'Spare server',
  apiKey: '',
  endpoint: 'http://localhost:1235/v1',
  favoriteModelIds: [],
}
const MENU_LABEL = t('settings:providers.card.menu.label', { name: LOCAL.displayName })
const BLOCKER_TITLE = 'Can\'t delete "Local llama.cpp" yet'
const CONFIRM_TITLE = 'Delete provider "Local llama.cpp"?'
const DEFAULT_BLOCKED: ProviderDeletionInspection = {
  status: 'blocked',
  blockers: { isDefault: true, appEmbedder: false, stories: [] },
}
const NO_IMPACT: ProviderDeletionInspection = {
  status: 'clear',
  impact: { profileIds: [], stories: [] },
}

/** What the fake writers were called with; each Remove story's first `beforeEach` empties it. */
const deletionLog = { inspect: [] as string[], remove: [] as string[] }
function resetDeletionLog() {
  deletionLog.inspect = []
  deletionLog.remove = []
}

/** `inspect` answers `inspection`; `remove` answers `removal`, landing a `deleted` in the store. */
function fakeDeletion(
  inspection: ProviderDeletionInspection,
  removal: DeleteProviderResult = { status: 'deleted' },
): ProviderDeletionWriters {
  return {
    inspect: async (providerId) => {
      deletionLog.inspect.push(providerId)
      return inspection
    },
    remove: async (providerId) => {
      deletionLog.remove.push(providerId)
      if (removal.status === 'deleted') {
        const current = appSettingsStore.getAppSettings()
        await hydrateAppSettings(async () => ({
          ...current,
          providers: current.providers.filter((provider) => provider.id !== providerId),
        }))
      }
      return removal
    },
    reload: async () => ({ status: 'ok' }),
  }
}

/** The card's `⋯ Remove`: a Popover on desktop, a bottom Sheet on phone, each a menuitem. */
async function pressRemove() {
  const card = await screen.findByTestId(CARD_ID, {}, WAIT)
  await userEvent.click(within(card).getByRole('button', { name: MENU_LABEL }))
  const item = await screen.findByRole('menuitem', { name: 'Remove' }, WAIT)
  await waitFor(() => expect(item).toBeVisible(), WAIT)
  await userEvent.click(item)
}

/** The card held the opener and is gone: focus lands on the add button, not on <body>. */
async function expectFocusOnAddButton() {
  await waitFor(
    () =>
      expect(
        screen.getByRole('button', { name: t('settings:providers.add.button') }),
      ).toHaveFocus(),
    WAIT,
  )
}

export const DeleteReturnsFocusToTheAddButton: Story = {
  beforeEach: [resetDeletionLog, seed([LOCAL, SPARE], SPARE.id)],
  render: () => <PanelHost deletion={fakeDeletion(NO_IMPACT)} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pressRemove()
    const confirm = await screen.findByRole('alertdialog', { name: CONFIRM_TITLE }, WAIT)
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete provider' }))
    await waitFor(() => expect(screen.queryByTestId(CARD_ID)).toBeNull(), WAIT)
    await expectFocusOnAddButton()
  },
}

/** The aim at Add provider belongs to the delete that landed, not to a dialog opened afterwards. */
export const DialogAfterADeleteReturnsToItsOwnOpener: Story = {
  beforeEach: [resetDeletionLog, seed([LOCAL, SPARE], SPARE.id)],
  render: () => {
    const writers = fakeDeletion(NO_IMPACT)
    return (
      <PanelHost
        deletion={{
          ...writers,
          inspect: async (providerId) =>
            providerId === SPARE.id ? DEFAULT_BLOCKED : writers.inspect(providerId),
        }}
      />
    )
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pressRemove()
    const confirm = await screen.findByRole('alertdialog', { name: CONFIRM_TITLE }, WAIT)
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete provider' }))
    await waitFor(() => expect(screen.queryByTestId(CARD_ID)).toBeNull(), WAIT)
    await expectFocusOnAddButton()

    const spare = await screen.findByTestId(`provider-card-${SPARE.id}`, {}, WAIT)
    const menu = within(spare).getByRole('button', {
      name: t('settings:providers.card.menu.label', { name: SPARE.displayName }),
    })
    await userEvent.click(menu)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }, WAIT))
    const blocker = await screen.findByRole('alertdialog', {}, WAIT)
    await userEvent.click(within(blocker).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(menu).toHaveFocus(), WAIT)
  },
}

/** The default can't go: the blocker says where to move it, with `OK` alone. */
function removeOnTheDefault(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    beforeEach: [resetDeletionLog, seed([LOCAL], LOCAL.id)],
    render: () => <PanelHost deletion={fakeDeletion(DEFAULT_BLOCKED)} />,
    play: async () => {
      await waitForTier(tier, WAIT)
      await pressRemove()
      // Phone: opensSheet holds the press until the menu's Sheet has gone.
      const dialog = await screen.findByRole('alertdialog', { name: BLOCKER_TITLE }, WAIT)
      await expect(dialog).toHaveAccessibleDescription(
        expect.stringContaining(
          "It's the default provider. Pick a different default in App Settings → Providers → Default before deleting it.",
        ),
      )
      expect(within(dialog).getAllByRole('button')).toHaveLength(1)
      await userEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
      expect(deletionLog).toEqual({ inspect: [LOCAL.id], remove: [] })
      expect(screen.getByTestId(CARD_ID)).toBeInTheDocument()
    },
  }
}

export const RemoveOnTheDefaultShowsTheBlocker = removeOnTheDefault('desktop')
export const RemoveOnTheDefaultShowsTheBlockerPhone = removeOnTheDefault('phone')

/**
 * A blocker that landed after the confirm opened turns the dialog into the blocker, which announces
 * itself and takes focus on `OK`.
 */
export const ConfirmThenBlockedTurnsIntoTheBlocker: Story = {
  beforeEach: [resetDeletionLog, seed([LOCAL, SPARE], SPARE.id)],
  render: () => (
    <PanelHost
      deletion={fakeDeletion(NO_IMPACT, {
        status: 'blocked',
        blockers: {
          isDefault: false,
          appEmbedder: false,
          stories: [{ id: 'story_a', title: 'The Long Night' }],
        },
      })}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await pressRemove()
    const confirm = await screen.findByRole('alertdialog', { name: CONFIRM_TITLE }, WAIT)
    await expect(confirm).toHaveAccessibleDescription(
      expect.stringContaining("This can't be undone."),
    )
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete provider' }))
    const blocker = await screen.findByRole('alertdialog', { name: BLOCKER_TITLE }, WAIT)
    const blockerLine =
      'The story "The Long Night" embeds through it. Switch its embedder in Story Settings → Memory before deleting it.'
    await expect(blocker).toHaveAccessibleDescription(expect.stringContaining(blockerLine))
    expect(within(blocker).getAllByRole('button')).toHaveLength(1)
    await waitFor(
      () => expect(within(blocker).getByRole('button', { name: 'OK' })).toHaveFocus(),
      WAIT,
    )
    expect(within(blocker).getByRole('alert')).toHaveTextContent(blockerLine)
    expect(deletionLog).toEqual({ inspect: [LOCAL.id], remove: [LOCAL.id] })
    expect(screen.getByTestId(CARD_ID)).toBeInTheDocument()
  },
}

/** A landed delete takes the card and its unsaved edits: the bar has nothing left to save. */
export const DeleteTakesTheCardAndItsEdits: Story = {
  beforeEach: [resetDeletionLog, seed([LOCAL, SPARE], SPARE.id)],
  render: () => <PanelHost deletion={fakeDeletion(NO_IMPACT)} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await screen.findByTestId(CARD_ID, {}, WAIT)
    await editName(card)
    await expectBarLists(NAME_LABEL)
    await pressRemove()
    const confirm = await screen.findByRole('alertdialog', { name: CONFIRM_TITLE }, WAIT)
    await waitFor(
      () => expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus(),
      WAIT,
    )
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete provider' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId(CARD_ID)).toBeNull(), WAIT)
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
    expect(screen.getByTestId(`provider-card-${SPARE.id}`)).toBeInTheDocument()
    expect(deletionLog).toEqual({ inspect: [LOCAL.id], remove: [LOCAL.id] })
  },
}
