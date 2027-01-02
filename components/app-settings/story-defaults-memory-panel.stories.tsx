import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { AppSettingsOp } from '@/lib/actions'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { putAppSettings, StoryDefaultsHarness } from './story-defaults-harness'
import { StoryDefaultsMemoryPanel } from './story-defaults-memory-panel'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }
// The label carries the platform's shortcut hint after the word.
const SAVE = new RegExp(`^${t('saveBar.save')}`)

const COPY = {
  intro: t('settings:storyDefaults.introMemory'),
  limitsHint: t('settings:storyDefaults.limits.hint'),
  loreCreates: t('settings:storyDefaults.limits.loreCreates'),
  loreCreatesCaption: t('settings:storyDefaults.limits.loreCreatesCaption'),
  fewerLore: t('settings:storyDefaults.limits.decrement'),
  moreLore: t('settings:storyDefaults.limits.increment'),
  manage: t('settings:embedderDefault.manageLink'),
  piggyback: t('storySettings:memory.knobs.piggyback'),
  overTag: t('storySettings:memory.headroom.overTag'),
  setWindow: t('storySettings:memory.headroom.setWindow'),
  invalidBudget: t('storySettings:memory.knobs.invalid.budget'),
}

const MODEL_ID = 'narrative-model'
const PROVIDER: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: PROVIDER.id, modelId: MODEL_ID },
}

/** The default narrative model with a known window. */
const seedWindow = (window: number) => () =>
  putAppSettings((current) => ({
    ...current,
    providers: [{ ...PROVIDER, contextWindowOverrides: { [MODEL_ID]: window } }],
    profiles: [NARRATIVE],
  }))

const seedCap = (closeLoreCreateCap: number) => () =>
  putAppSettings((current) => ({ ...current, closeLoreCreateCap }))

/** What saves committed, oldest first; emptied before each story. */
const committed: (readonly AppSettingsOp[])[] = []

const NO_LINK_REQUEST: SettingsLinkRequest = { seq: 0, link: { tab: null, request: null } }

const meta: Meta<typeof StoryDefaultsMemoryPanel> = {
  title: 'Compounds/AppSettings/StoryDefaultsMemoryPanel',
  component: StoryDefaultsMemoryPanel,
  parameters: { layout: 'fullscreen' },
  args: { linkRequest: NO_LINK_REQUEST, active: true, requestTab: fn() },
  render: (args) => (
    <StoryDefaultsHarness onCommit={(ops) => committed.push(ops)}>
      <StoryDefaultsMemoryPanel {...args} />
    </StoryDefaultsHarness>
  ),
  beforeEach: () => {
    committed.length = 0
    appSettingsStore.__reset()
  },
}

export default meta
type Story = StoryObj<typeof StoryDefaultsMemoryPanel>

const button = (name: string) => screen.getByRole('button', { name })
/** Found anew each time: the line unmounts while a budget is blank. */
const budgetsLine = () => screen.findByTestId('story-defaults-budgets', {}, WAIT)
const expectBudgetsLine = (text: string) =>
  waitFor(() => expect(screen.getByTestId('story-defaults-budgets').textContent).toBe(text), WAIT)
const loreCap = () => within(screen.getByTestId('lore-create-cap'))

async function replaceText(testID: string, text: string) {
  const input = screen.getByTestId(testID)
  await userEvent.clear(input)
  await userEvent.type(input, text)
}

/** Presses Save and waits for the bar to go: the tab reads clean. */
async function saveAndClean() {
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  const save = within(bar).getByRole('button', { name: SAVE })
  await waitFor(() => expect(save).toBeEnabled(), WAIT)
  await userEvent.click(save)
  await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
}

function sectionsInOrder(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      const headings = screen.getAllByRole('heading')
      expect(headings.map((heading) => heading.textContent)).toEqual([
        t('storySettings:memory.knobs.chapterClose'),
        t('storySettings:memory.knobs.promptContext'),
        t('storySettings:memory.knobs.classifier'),
        t('storySettings:memory.knobs.budgets'),
        t('storySettings:memory.knobs.keyword'),
        t('settings:embedderDefault.heading'),
        t('settings:storyDefaults.limits.heading'),
      ])
      expect(
        screen.getByText(COPY.intro).compareDocumentPosition(headings[0]!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(button(COPY.manage)).toBeVisible()

      const limits = within(screen.getByTestId('app-wide-limits'))
      expect(limits.getByText(COPY.limitsHint)).toBeVisible()
      expect(limits.getByText(COPY.loreCreates)).toBeVisible()
      expect(limits.getByText(COPY.loreCreatesCaption)).toBeVisible()
      expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
    },
  }
}

export const SectionsInOrder = sectionsInOrder('desktop')
export const SectionsInOrderPhone = sectionsInOrder('phone')

/** A branch's status, its record and a manual run are a story's, so none has a place here. */
export const PiggybackIsLiveAlone: Story = {
  play: async () => {
    const toggle = await screen.findByRole('switch', { name: COPY.piggyback }, WAIT)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByTestId('classifier-status-block')).not.toBeInTheDocument()
    expect(screen.queryByTestId('piggyback-record')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('storySettings:memory.classifier.runNow.label') }),
    ).not.toBeInTheDocument()

    await userEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'), WAIT)
    await saveAndClean()
    expect(committed).toEqual([
      [{ kind: 'patch-default-story-settings', patch: { set: { piggybackMode: 'on' } } }],
    ])
  },
}

export const SummaryWithNoWindow: Story = {
  play: async () => {
    await expectBudgetsLine('Budgets: 5,500 tokens')
    expect(screen.queryByTestId('memory-budget-total')).not.toBeInTheDocument()

    await replaceText('memory-budget-lore', '2000')
    await expectBudgetsLine('Budgets: 5,700 tokens')
  },
}

export const SummaryFitsTheWindow: Story = {
  beforeEach: seedWindow(32_768),
  play: async () => {
    await expectBudgetsLine(
      'Budgets: 5,500 tokens of 32,768 default narrative window (before scene, history & prompt overhead)',
    )
  },
}

/** A warning, never a block: the window may change, or a story may take another model. */
export const SummaryWarnsOverTheWindow: Story = {
  beforeEach: seedWindow(4096),
  play: async () => {
    const line = await budgetsLine()
    expect(line).toHaveTextContent('Budgets: 5,500 tokens of 4,096 default narrative window')
    expect(within(line).getByText(COPY.overTag)).toBeVisible()
    expect(within(line).getByText('The budgets alone exceed the 4,096-token window.')).toBeVisible()
    expect(screen.queryByText(COPY.setWindow, { exact: false })).not.toBeInTheDocument()

    await replaceText('memory-budget-lore', '2000')
    await waitFor(() => {
      const raised = screen.getByTestId('story-defaults-budgets')
      expect(raised).toHaveTextContent('Budgets: 5,700 tokens of 4,096 default narrative window')
      expect(within(raised).getByText(COPY.overTag)).toBeVisible()
    }, WAIT)
    await saveAndClean()
    expect(committed).toEqual([
      [
        {
          kind: 'patch-default-story-settings',
          patch: {
            set: {
              retrievalBudgets: {
                entities: 1200,
                lore: 2000,
                happenings: 1500,
                threads: 400,
                chapters: 600,
              },
            },
          },
        },
      ],
    ])
  },
}

export const SummaryGoesWithABlankBudget: Story = {
  play: async () => {
    await budgetsLine()
    const lore = screen.getByTestId('memory-budget-lore')
    await userEvent.clear(lore)
    await waitFor(
      () => expect(screen.queryByTestId('story-defaults-budgets')).not.toBeInTheDocument(),
      WAIT,
    )
    expect(screen.queryByTestId('memory-budget-total')).not.toBeInTheDocument()
    const panel = within(screen.getByTestId('story-defaults-memory'))
    expect(panel.getByText(COPY.invalidBudget)).toBeVisible()
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    expect(within(bar).getByRole('button', { name: SAVE })).toBeDisabled()
    expect(within(bar).getByLabelText(COPY.invalidBudget)).toBeInTheDocument()

    await userEvent.type(lore, '1800')
    await expectBudgetsLine('Budgets: 5,500 tokens')
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
  },
}

export const LoreCapStopsAtZero: Story = {
  beforeEach: seedCap(1),
  play: async () => {
    await screen.findByTestId('lore-create-cap', {}, WAIT)
    await userEvent.click(button(COPY.fewerLore))
    await waitFor(() => expect(loreCap().getByText('0')).toBeVisible(), WAIT)
    expect(button(COPY.fewerLore)).toBeDisabled()
    expect(button(COPY.moreLore)).toBeEnabled()
  },
}

export const LoreCapStopsAtTwenty: Story = {
  beforeEach: seedCap(19),
  play: async () => {
    await screen.findByTestId('lore-create-cap', {}, WAIT)
    await userEvent.click(button(COPY.moreLore))
    await waitFor(() => expect(loreCap().getByText('20')).toBeVisible(), WAIT)
    expect(button(COPY.moreLore)).toBeDisabled()
    expect(button(COPY.fewerLore)).toBeEnabled()
  },
}

function saveLandsAKnobAndTheCap(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      await userEvent.click(button(COPY.fewerLore))
      await replaceText('memory-cadence', '7')
      const bar = await screen.findByTestId('save-bar', {}, WAIT)
      await waitFor(
        () =>
          expect(within(bar).getByRole('status')).toHaveTextContent(
            [
              t('storySettings:memory.knobs.field.classifierCadence'),
              t('settings:storyDefaults.limits.field'),
            ].join(', '),
          ),
        WAIT,
      )
      await saveAndClean()

      expect(committed).toEqual([
        [
          { kind: 'patch-default-story-settings', patch: { set: { classifierCadence: 7 } } },
          { kind: 'set-lore-create-cap', value: 2 },
        ],
      ])
      expect(appSettingsStore.getAppSettings().defaultStorySettings.classifierCadence).toBe(7)
      expect(screen.getByTestId('memory-cadence')).toHaveValue('7')
      expect(loreCap().getByText('2')).toBeVisible()

      // Back on what the app ships with, the key goes, and the field shows the default by itself.
      await replaceText('memory-cadence', '5')
      await saveAndClean()
      expect(committed[1]).toEqual([
        { kind: 'patch-default-story-settings', patch: { remove: ['classifierCadence'] } },
      ])
      expect(appSettingsStore.getAppSettings().defaultStorySettings).not.toHaveProperty(
        'classifierCadence',
      )
      expect(screen.getByTestId('memory-cadence')).toHaveValue('5')
    },
  }
}

export const SaveLandsAKnobAndTheCap = saveLandsAKnobAndTheCap('desktop')
export const SaveLandsAKnobAndTheCapPhone = saveLandsAKnobAndTheCap('phone')

export const ManageAsksForEmbeddingModels: Story = {
  args: { requestTab: fn() },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('button', { name: COPY.manage }, WAIT))
    expect(args.requestTab).toHaveBeenCalledWith('embedding-models')
  },
}
