import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { hydrateAppSettings } from '@/lib/stores'

import { providerFieldLabel } from './provider-card-reasons'
import { ProvidersPanel } from './providers-panel'
import { AppSettingsSaveSessionProvider } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'
import type { SettingsLink } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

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
const ADD_LINK: SettingsLink = { tab: 'providers', addProvider: true, landing: null }
const NO_LINK_REQUEST: SettingsLinkRequest = {
  seq: 0,
  link: { tab: null, addProvider: false, landing: null },
}

const seed = (providers: ProviderInstance[]) => async () => {
  await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
}

const noCommit = async () => {}

/** The tab as the route hosts it: one session, the panel in a scroller, the bar below. */
function PanelHost() {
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
          <ProvidersPanel linkRequest={linkRequest} active />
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
