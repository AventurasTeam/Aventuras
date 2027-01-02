import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { AppSettingsOp } from '@/lib/actions'
import type { StoryMode, SuggestionCategory } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { StoryDefaultsComposerPanel } from './story-defaults-composer-panel'
import { putAppSettings, StoryDefaultsHarness } from './story-defaults-harness'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }
// The label carries the platform's shortcut hint after the word.
const SAVE = new RegExp(`^${t('saveBar.save')}`)

const COPY = {
  intro: t('settings:storyDefaults.intro'),
  modes: t('storySettings:generation.composerModes'),
  suggestions: t('storySettings:generation.suggestions'),
  wrapFirst: t('storySettings:generation.wrapPov.first'),
  wrapPovNewStories: t('storySettings:generation.composerWrapPovNewStories'),
  add: t('suggestionCategories.addAria'),
  labelPlaceholder: t('suggestionCategories.labelPlaceholder'),
  menu: t('settings:storyDefaults.categories.menu'),
  reset: t('settings:storyDefaults.categories.reset'),
  emptyAdventure: t('settings:storyDefaults.categories.empty.adventure'),
  deleteBody: t('settings:storyDefaults.categories.deleteBody.adventure'),
  deleteLastBody: t('settings:storyDefaults.categories.deleteLastBody.adventure'),
  cancel: t('cancel'),
}
const FIELD = {
  suggestions: t('storySettings:generation.field.suggestions'),
  adventure: t('settings:storyDefaults.categories.field.adventure'),
  creative: t('settings:storyDefaults.categories.field.creative'),
}

/** The save bar's reason for an Adventure list that breaks `problem`. */
const adventureReason = (problem: 'empty-label' | 'duplicate-label') =>
  t('settings:storyDefaults.categories.invalid', {
    mode: t('settings:storyDefaults.categories.mode.adventure'),
    reason: t(`storySettings:generation.invalid.${problem}`),
  })

function category(id: string, label: string, order: number): SuggestionCategory {
  return { id, label, promptHint: '', color: 'red', enabled: true, order }
}
const STRIKE = category('adv_strike', 'Strike', 0)
const PALETTES = {
  adventure: [STRIKE, category('adv_talk', 'Talk', 1)],
  creative: [category('cre_beat', 'Beat', 0), category('cre_turn', 'Turn', 1)],
}

/** What saves committed, oldest first; emptied before each story. */
const committed: (readonly AppSettingsOp[])[] = []

const meta: Meta<typeof StoryDefaultsComposerPanel> = {
  title: 'Compounds/AppSettings/StoryDefaultsComposerPanel',
  component: StoryDefaultsComposerPanel,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <StoryDefaultsHarness onCommit={(ops) => committed.push(ops)}>
      <StoryDefaultsComposerPanel />
    </StoryDefaultsHarness>
  ),
  beforeEach: async () => {
    committed.length = 0
    appSettingsStore.__reset()
    await putAppSettings((current) => ({ ...current, defaultSuggestionCategories: PALETTES }))
  },
}

export default meta
type Story = StoryObj<typeof StoryDefaultsComposerPanel>

/** Adventure with its one category, which a single delete empties. */
const seedOneCategory = () =>
  putAppSettings((current) => ({
    ...current,
    defaultSuggestionCategories: { ...PALETTES, adventure: [STRIKE] },
  }))

const field = (id: string) => screen.getByTestId(`suggestion-category-label-${id}`)
const pane = (mode: StoryMode) => within(screen.getByTestId(`default-categories-${mode}`))
/** The top and bottom borders of the box around a mode's rows. */
const listBorders = (mode: StoryMode) => {
  const style = getComputedStyle(pane(mode).getByTestId('suggestion-category-list'))
  return [style.borderTopWidth, style.borderBottomWidth]
}
const labelsIn = (mode: StoryMode) =>
  pane(mode)
    .queryAllByTestId(/^suggestion-category-label-/)
    .map((input) => (input as HTMLInputElement).value)

// tabs.md → Tab-strip overflow rule: two tabs are a strip, and a segment on phone.
async function showMode(tier: Tier, mode: StoryMode) {
  await userEvent.click(
    screen.getByRole(tier === 'phone' ? 'radio' : 'tab', {
      name: t(`settings:storyDefaults.categories.mode.${mode}`),
    }),
  )
  await screen.findByTestId(`default-categories-${mode}`, {}, WAIT)
}

const findBar = () => screen.findByTestId('save-bar', {}, WAIT)

async function expectBarLists(labels: string) {
  const bar = await findBar()
  await waitFor(() => expect(within(bar).getByRole('status')).toHaveTextContent(labels), WAIT)
}

async function expectSaveRefused(reason: string) {
  const bar = await findBar()
  await waitFor(() => expect(within(bar).getByLabelText(reason)).toBeInTheDocument(), WAIT)
  expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
}

/** Presses Save, which must be live, and waits for the bar to go: the tab reads clean. */
async function saveAndClean() {
  const save = within(await findBar()).getByRole('button', { name: SAVE })
  await waitFor(() => expect(save).toBeEnabled(), WAIT)
  await userEvent.click(save)
  await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
}

async function askToDelete(id: string): Promise<HTMLElement> {
  await userEvent.click(screen.getByTestId(`suggestion-category-delete-${id}`))
  return screen.findByRole('alertdialog', {}, WAIT)
}

async function dialogGone() {
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(), WAIT)
}

async function deleteCategory(id: string) {
  await askToDelete(id)
  await userEvent.click(screen.getByTestId('confirm-delete-category'))
  await dialogGone()
}

function firstPersonFromAnEmptyStore(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    beforeEach: () => putAppSettings((current) => ({ ...current, defaultStorySettings: {} })),
    play: async () => {
      await waitForTier(tier, WAIT)
      expect(screen.getByText(COPY.intro)).toBeVisible()
      expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
        t('settings:storyDefaults.composer.heading'),
        t('settings:storyDefaults.categories.heading'),
      ])
      expect(screen.getByRole('radio', { name: COPY.wrapFirst })).toBeChecked()
      expect(screen.getByText(COPY.wrapPovNewStories)).toBeVisible()
      const modes = screen.getByRole('switch', { name: COPY.modes })
      expect(modes).toHaveAttribute('aria-checked', 'true')
      expect(modes).not.toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByRole('switch', { name: COPY.suggestions })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(within(screen.getByTestId('suggestion-count')).getByText('3')).toBeVisible()
      expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
    },
  }
}

export const FirstPersonFromAnEmptyStore = firstPersonFromAnEmptyStore('desktop')
export const FirstPersonFromAnEmptyStorePhone = firstPersonFromAnEmptyStore('phone')

function editSurvivesALookAtTheOtherMode(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      await userEvent.type(field('adv_strike'), ' hard')
      await expectBarLists(FIELD.adventure)

      await showMode(tier, 'creative')
      expect(screen.queryByTestId('default-categories-adventure')).not.toBeInTheDocument()
      expect(labelsIn('creative')).toEqual(['Beat', 'Turn'])
      await expectBarLists(FIELD.adventure)

      await showMode(tier, 'adventure')
      expect(labelsIn('adventure')).toEqual(['Strike hard', 'Talk'])
    },
  }
}

export const EditSurvivesALookAtTheOtherMode = editSurvivesALookAtTheOtherMode('desktop')
export const EditSurvivesALookAtTheOtherModePhone = editSurvivesALookAtTheOtherMode('phone')

/** An empty list isn't an error here: new stories then take the built-in one. */
export const AnEmptiedListSaves: Story = {
  beforeEach: seedOneCategory,
  play: async () => {
    await screen.findByTestId('default-categories', {}, WAIT)
    expect(screen.queryByText(COPY.emptyAdventure)).not.toBeInTheDocument()
    const dialog = await askToDelete('adv_strike')
    // The dialog fades in.
    await waitFor(() => expect(within(dialog).getByText(COPY.deleteLastBody)).toBeVisible(), WAIT)
    await userEvent.click(screen.getByTestId('confirm-delete-category'))
    await dialogGone()
    expect(labelsIn('adventure')).toEqual([])
    expect(await screen.findByText(COPY.emptyAdventure, {}, WAIT)).toBeVisible()

    await saveAndClean()
    expect(committed).toEqual([
      [{ kind: 'set-default-suggestion-categories', mode: 'adventure', categories: [] }],
    ])
    expect(screen.getByText(COPY.emptyAdventure)).toBeVisible()
  },
}

export const DuplicateLabelNamesTheMode: Story = {
  play: async () => {
    await screen.findByTestId('default-categories', {}, WAIT)
    await userEvent.clear(field('adv_talk'))
    await userEvent.type(field('adv_talk'), 'strike')
    await expectSaveRefused(adventureReason('duplicate-label'))

    // The reason stands with the other mode shown.
    await showMode('desktop', 'creative')
    await expectSaveRefused(adventureReason('duplicate-label'))
    expect(committed).toEqual([])
  },
}

/** The list still seeds a story that turns suggestions on later. */
export const SuggestionsOffKeepsTheEditorLive: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole('switch', { name: COPY.suggestions }, WAIT))
    const count = within(screen.getByTestId('suggestion-count'))
    await waitFor(() => {
      for (const step of count.getAllByRole('button')) expect(step).toBeDisabled()
    }, WAIT)

    expect(screen.getByRole('button', { name: COPY.add })).toBeEnabled()
    expect(screen.getByTestId('suggestion-category-delete-adv_strike')).toBeEnabled()
    expect(field('adv_strike')).not.toHaveAttribute('readonly')
    await userEvent.type(field('adv_strike'), ' hard')
    await expectBarLists([FIELD.suggestions, FIELD.adventure].join(', '))
  },
}

function resetRestoresTheShownModeAlone(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      await showMode(tier, 'creative')
      await userEvent.type(field('cre_beat'), ' drop')
      await showMode(tier, 'adventure')
      await userEvent.type(field('adv_strike'), ' hard')

      await userEvent.click(screen.getByRole('button', { name: COPY.menu }))
      const entry = await screen.findByRole('menuitem', { name: COPY.reset }, WAIT)
      await waitFor(() => expect(entry).toBeVisible(), WAIT)
      await userEvent.click(entry)
      // Phone: the press is held until the menu's Sheet has gone.
      await screen.findByRole(
        'alertdialog',
        { name: t('settings:storyDefaults.categories.resetTitle.adventure') },
        WAIT,
      )
      expect(labelsIn('adventure')).toEqual(['Strike hard', 'Talk'])
      await userEvent.click(screen.getByTestId('confirm-reset-categories'))
      await dialogGone()

      await waitFor(
        () => expect(labelsIn('adventure')).toEqual(['Action', 'Dialogue', 'Examine', 'Move']),
        WAIT,
      )
      await showMode(tier, 'creative')
      expect(labelsIn('creative')).toEqual(['Beat drop', 'Turn'])

      await saveAndClean()
      const { adventure, creative } = appSettingsStore.getAppSettings().defaultSuggestionCategories
      expect(adventure.map((row) => row.label)).toEqual(['Action', 'Dialogue', 'Examine', 'Move'])
      expect(creative.map((row) => row.label)).toEqual(['Beat drop', 'Turn'])
    },
  }
}

export const ResetRestoresTheShownModeAlone = resetRestoresTheShownModeAlone('desktop')
export const ResetRestoresTheShownModeAlonePhone = resetRestoresTheShownModeAlone('phone')

export const DeleteAsksWithTheDefaultsBody: Story = {
  play: async () => {
    await screen.findByTestId('default-categories', {}, WAIT)
    const dialog = await askToDelete('adv_strike')
    // The dialog fades in.
    await waitFor(() => expect(within(dialog).getByText(COPY.deleteBody)).toBeVisible(), WAIT)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.cancel }))
    await dialogGone()
    expect(labelsIn('adventure')).toEqual(['Strike', 'Talk'])
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()

    await deleteCategory('adv_strike')
    await waitFor(() => expect(labelsIn('adventure')).toEqual(['Talk']), WAIT)
    await expectBarLists(FIELD.adventure)
  },
}

export const BothDirtyModesAreNamed: Story = {
  play: async () => {
    await screen.findByTestId('default-categories', {}, WAIT)
    await showMode('desktop', 'creative')
    await userEvent.type(field('cre_beat'), ' drop')
    await showMode('desktop', 'adventure')
    await userEvent.type(field('adv_strike'), ' hard')
    await expectBarLists([FIELD.adventure, FIELD.creative].join(', '))
  },
}

export const ARowAddedToAnEmptiedListNeedsALabel: Story = {
  beforeEach: seedOneCategory,
  play: async () => {
    await screen.findByTestId('default-categories', {}, WAIT)
    expect(listBorders('adventure')).toEqual(['1px', '1px'])
    await deleteCategory('adv_strike')
    await screen.findByText(COPY.emptyAdventure, {}, WAIT)
    // Bordered with nothing in it, the box draws a stray rule.
    await waitFor(() => expect(listBorders('adventure')).toEqual(['0px', '0px']), WAIT)

    await userEvent.click(screen.getByRole('button', { name: COPY.add }))
    await waitFor(
      () => expect(screen.queryByText(COPY.emptyAdventure)).not.toBeInTheDocument(),
      WAIT,
    )
    await waitFor(() => expect(listBorders('adventure')).toEqual(['1px', '1px']), WAIT)
    await expectSaveRefused(adventureReason('empty-label'))

    await userEvent.type(pane('adventure').getByPlaceholderText(COPY.labelPlaceholder), 'Scheme')
    await saveAndClean()
    expect(committed).toEqual([
      [
        {
          kind: 'set-default-suggestion-categories',
          mode: 'adventure',
          categories: [
            {
              id: expect.any(String),
              label: 'Scheme',
              promptHint: '',
              color: '',
              enabled: true,
              order: 0,
            },
          ],
        },
      ],
    ])
    expect(labelsIn('adventure')).toEqual(['Scheme'])
  },
}
