import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useCallback, useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { character } from '@/components/entity/lead-story-fixtures'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { stubNavigation } from '@/hooks/stub-navigation'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { BranchLeadReadProvider, type BranchLeadReads } from '@/hooks/use-branch-lead'
import type { StorySettingsSessionPatch } from '@/lib/actions'
import { STORY_SETTINGS_DEFAULTS, type StoryDefinition, type StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, generationStore } from '@/lib/stores'

import { externalCell } from './external-cell'
import { GenerationPanel, type GenerationPanelProps } from './generation-panel'
import type { StoryDefinitionState } from './panel-data'
import { StorySettingsSaveSessionProvider, useStorySettingsSaveSession } from './save-session'
import { StorySettingsDialogs, StorySettingsSaveBar } from './save-session-chrome'

const DEFINITION: StoryDefinition = {
  mode: 'creative',
  narration: 'third',
  genre: { label: 'Noir', promptBody: 'Rain, debt, and bad options.' },
  tone: { label: 'Bleak', promptBody: 'Nobody gets a clean win.' },
  setting: 'A harbour city that never dried out.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 1948 },
}

const SETTINGS: StorySettings = {
  ...STORY_SETTINGS_DEFAULTS,
  composerModesEnabled: true,
  suggestionsEnabled: true,
  suggestionCategories: [
    {
      id: 'cat-combat',
      label: 'Combat',
      promptHint: 'A decisive strike, block, or retreat.',
      color: 'red',
      enabled: true,
      order: 0,
    },
    {
      id: 'cat-banter',
      label: 'Banter',
      promptHint: 'A barbed line aimed at whoever is closest.',
      color: 'blue',
      enabled: true,
      order: 1,
    },
  ],
}

const MIRA = character('char_mira', 'Mira', { isLead: 1 })
const KAEL = character('char_kael', 'Kael')
const withALead = async () => [MIRA]
const withNoLead = async () => [KAEL]

const IN_FLIGHT = t('generationGate.inFlight')
// Phone width at phone390: a fixed 720 would lay the form's rows out two-column there.
const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const

/** Whether the tab shows; a cell, since a click can't reach a button under an open overlay. */
const tabShown = externalCell(true)
/** A run that starts under an open overlay; a cell, for the same reason. */
const runStarted = externalCell(false)

/** The route's turns read, once a play has it answer again; undefined leaves it to the args. */
const turnsReread = externalCell<boolean | null | undefined>(undefined)

/** Stands in for the surface's back arrow, which asks the session before it leaves. */
function LeaveButton({ onLeave }: { onLeave: () => void }) {
  const session = useStorySettingsSaveSession()
  return (
    <Button variant="secondary" size="sm" onPress={() => session.requestLeave(onLeave)}>
      <Text>Request leave</Text>
    </Button>
  )
}

type HarnessProps = Pick<GenerationPanelProps, 'settings' | 'storyStatus' | 'hasTurns'> & {
  definition: StoryDefinition
  /** Takes the place of the `ok` state over `definition`. */
  unreadable?: Exclude<StoryDefinitionState, { status: 'ok' }>
  characters: BranchLeadReads['characters']
  /** How many other branches have no lead. */
  leadlessBranches: BranchLeadReads['leadlessBranches']
  /** A run holds the story's edits. */
  blocked?: boolean
  onCommit: (patch: StorySettingsSessionPatch) => Promise<unknown>
  onLeave: () => void
}

function Harness({
  settings,
  definition,
  unreadable,
  storyStatus,
  hasTurns: firstRead,
  characters,
  leadlessBranches,
  blocked = false,
  onCommit,
  onLeave,
}: HarnessProps) {
  const [cell] = useState(() => externalCell({ settings, definition }))
  const stored = useSyncExternalStore(cell.subscribe, cell.get)
  const [reads] = useState<BranchLeadReads>(() => ({ characters, leadlessBranches }))
  const active = useSyncExternalStore(tabShown.subscribe, tabShown.get)
  const started = useSyncExternalStore(runStarted.subscribe, runStarted.get)
  const held = blocked || started
  const reread = useSyncExternalStore(turnsReread.subscribe, turnsReread.get)
  const hasTurns = reread === undefined ? firstRead : reread
  const commit = useCallback(
    async (patch: StorySettingsSessionPatch) => {
      await onCommit(patch)
      const before = cell.get()
      cell.set({
        settings: { ...before.settings, ...patch.settings },
        definition: { ...before.definition, ...patch.definition },
      })
    },
    [cell, onCommit],
  )
  /** Another Story Settings screen of the story saves its setting. */
  const saveElsewhere = () => {
    const before = cell.get()
    cell.set({
      ...before,
      definition: { ...before.definition, setting: 'The harbour is drained.' },
    })
  }
  const disabledReason = held ? IN_FLIGHT : undefined
  return (
    <BranchLeadReadProvider value={reads}>
      <View className="gap-4 rounded-md bg-bg-base p-4" style={FRAME_STYLE}>
        <TierMark />
        <StorySettingsSaveSessionProvider onCommit={commit} confirmFlagged={hasTurns !== false}>
          <GenerationPanel
            storyId="s1"
            branchId="b1"
            settings={stored.settings}
            definition={unreadable ?? { status: 'ok', definition: stored.definition }}
            storyStatus={storyStatus}
            hasTurns={hasTurns}
            active={active}
            disabled={held}
            disabledReason={disabledReason}
          />
          <StorySettingsSaveBar enabled blocked={held} disabledReason={disabledReason} />
          <StorySettingsDialogs blocked={held} disabledReason={disabledReason} />
          <LeaveButton onLeave={onLeave} />
          <Button variant="secondary" size="sm" onPress={saveElsewhere}>
            <Text>Save setting elsewhere</Text>
          </Button>
        </StorySettingsSaveSessionProvider>
      </View>
    </BranchLeadReadProvider>
  )
}

/** The line asking for a lead, with or without someone to pick: for a check that none shows. */
const ANY_LEAD_LINE = /^This story needs a lead/

const COPY = {
  mode: t('storySettings:generation.mode'),
  narration: t('storySettings:generation.narration'),
  lead: t('storySettings:generation.lead'),
  leadNone: t('storySettings:generation.leadNone'),
  leadNeeded: t('storySettings:generation.leadNeeded'),
  leadFailed: t('storySettings:generation.leadFailed'),
  leadRetry: t('storySettings:generation.leadRetry'),
  composerModes: t('storySettings:generation.composerModes'),
  wrapPov: t('storySettings:generation.composerWrapPov'),
  suggestions: t('storySettings:generation.suggestions'),
  aidsMenu: t('storySettings:generation.menu'),
  reset: t('storySettings:generation.reset'),
  browse: {
    genre: t('wizard:world.browseGenrePresets'),
    tone: t('wizard:world.browseTonePresets'),
  },
}
// Written out: what the user reads is what these plays are about.
const LEAD_REQUIRED_ON_TAB =
  'Generation: This mode or narration needs a lead on this branch. Set one first.'

const MODE_LOCKED = 'The mode is set once the story has its first turn.'
const MODE_OPEN = 'The mode can change until the story has its first turn.'

const navigation = stubNavigation(true)

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/GenerationPanel',
  component: Harness,
  parameters: { layout: 'padded' },
  args: {
    settings: SETTINGS,
    definition: DEFINITION,
    storyStatus: 'active',
    hasTurns: true,
    characters: withALead,
    leadlessBranches: fn(async () => 0),
    onCommit: fn(async () => {}),
    onLeave: fn(),
  },
  beforeEach: () => {
    appSettingsStore.__reset()
    generationStore.__reset()
    tabShown.set(true)
    runStarted.set(false)
    turnsReread.set(undefined)
  },
}

export default meta
type Story = StoryObj<typeof Harness>

function segment(group: string, option: string): HTMLElement {
  return within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', {
    name: option,
  })
}
const MODE_LINES = {
  adventure: ['Adventure', 'You play a character. AI runs the world.'],
  creative: ['Creative', 'You direct or write. AI continues the story.'],
} as const
const NARRATION_LINES = {
  '1st': ['1st', '"I drew…"'],
  '2nd': ['2nd', '"You drew…"'],
  '3rd': ['3rd', '"Aria drew…"'],
} as const
const modeOption = (value: keyof typeof MODE_LINES) =>
  segment(COPY.mode, MODE_LINES[value].join(' '))
const narrationOption = (value: keyof typeof NARRATION_LINES) =>
  segment(COPY.narration, NARRATION_LINES[value].join(' '))
const wrapFirst = () => segment(COPY.wrapPov, t('storySettings:generation.wrapPov.first'))

const leadButton = () => screen.getByRole('button', { name: new RegExp(`^${COPY.lead}`) })
const leadNamed = (name: string) =>
  screen.findByRole('button', {
    name: t('picker.fieldLabel', { label: COPY.lead, value: name }),
  })
/** The field is disabled until its read has landed. */
const leadRead = () => waitFor(() => expect(leadButton()).toBeEnabled())

const saveBar = () => screen.findByTestId('save-bar')
const saveButton = (bar: HTMLElement) => within(bar).getByRole('button', { name: /^Save/ })
const sessionClean = () =>
  waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument())
const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
const listGone = () => waitFor(() => expect(screen.queryAllByRole('option')).toHaveLength(0))

const CONTENT_FIELDS = [
  'definition-genre-label',
  'definition-genre-body',
  'definition-tone-label',
  'definition-tone-body',
]

async function pickPreset(field: 'genre' | 'tone', name: string): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: COPY.browse[field] }))
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }))
}

function proseOf(field: 'genre' | 'tone'): string {
  return (screen.getByTestId(`definition-${field}-body`) as HTMLTextAreaElement).value
}

function expectInOrder(nodes: readonly Element[]): void {
  for (let i = 1; i < nodes.length; i++) {
    const position = nodes[i - 1].compareDocumentPosition(nodes[i])
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
}

function expectNoDefinitionFields(): void {
  expect(screen.queryByRole('radiogroup', { name: COPY.mode })).not.toBeInTheDocument()
  expect(screen.queryByRole('radiogroup', { name: COPY.narration })).not.toBeInTheDocument()
  expect(screen.queryByTestId('definition-setting')).not.toBeInTheDocument()
  expect(screen.queryByTestId('definition-genre-label')).not.toBeInTheDocument()
  expect(screen.queryByTestId('definition-tone-body')).not.toBeInTheDocument()
  expect(screen.queryByTestId('generation-content-notice')).not.toBeInTheDocument()
}

export const ShowsBothNoticesOnAStoryWithTurns: Story = {
  play: async () => {
    const flagged = await screen.findByTestId('generation-flagged-notice')
    expect(flagged).toHaveTextContent(
      'Saving a change to narration or wrap point of view asks first, since the story is under way.',
    )
    const content = screen.getByTestId('generation-content-notice')
    expect(content).toHaveTextContent(
      "Edits to genre, tone and setting propagate from the next turn forward. They replace the current text — undo doesn't reach story settings.",
    )
    expectInOrder([
      flagged,
      screen.getByRole('radiogroup', { name: COPY.mode }),
      leadButton(),
      screen.getByRole('radiogroup', { name: COPY.narration }),
      content,
      screen.getByTestId('definition-genre-label'),
      screen.getByTestId('definition-genre-body'),
      screen.getByTestId('definition-tone-label'),
      screen.getByTestId('definition-tone-body'),
      screen.getByTestId('definition-setting'),
      screen.getByTestId('authoring-aids-panel'),
    ])
    expect(screen.queryByTestId('generation-draft-notice')).not.toBeInTheDocument()
  },
}

export const ExplainsEachModeAndNarration: Story = {
  play: async () => {
    const cells = [
      ...(['adventure', 'creative'] as const).map((v) => [modeOption(v), MODE_LINES[v]] as const),
      ...(['1st', '2nd', '3rd'] as const).map(
        (v) => [narrationOption(v), NARRATION_LINES[v]] as const,
      ),
    ]
    for (const [cell, [label, line]] of cells) {
      expect(within(cell).getByText(label)).toBeVisible()
      expect(within(cell).getByText(line)).toBeVisible()
    }
  },
}

export const ShowsTheContentNoticeAloneBeforeTheFirstTurn: Story = {
  args: { hasTurns: false },
  play: async () => {
    expect(await screen.findByTestId('generation-content-notice')).toBeInTheDocument()
    expect(screen.queryByTestId('generation-flagged-notice')).not.toBeInTheDocument()
  },
}

export const TheModeIsSetOnceTheStoryHasATurn: Story = {
  play: async ({ args }) => {
    await leadRead()
    expect(screen.getByText(MODE_LOCKED)).toBeVisible()
    for (const option of [modeOption('adventure'), modeOption('creative')]) {
      expect(option).toHaveAttribute('aria-disabled', 'true')
      expect(option.closest('[title]')).toHaveAttribute('title', MODE_LOCKED)
    }
    expect(modeOption('creative')).toBeChecked()
    expect(narrationOption('1st')).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('definition-setting')).not.toHaveAttribute('readonly')

    await userEvent.type(screen.getByTestId('definition-genre-label'), 'r')
    await userEvent.click(saveButton(await saveBar()))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        definition: { genre: { ...DEFINITION.genre, label: 'Noirr' } },
      }),
    )
  },
}

export const TheModeIsSetOnAPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  play: async () => {
    await waitForTier('phone')
    expect(screen.getByText(MODE_LOCKED)).toBeVisible()
  },
}

export const AnEmptyStoryChangesItsModeWithoutAsking: Story = {
  args: { hasTurns: false },
  play: async ({ args }) => {
    await leadRead()
    expect(screen.getByText(MODE_OPEN)).toBeVisible()
    await userEvent.click(modeOption('adventure'))
    await userEvent.click(saveButton(await saveBar()))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({ definition: { mode: 'adventure' } }),
    )
    await sessionClean()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(modeOption('adventure')).toBeChecked()
  },
}

export const ATurnUnderAnUnsavedModePutsItBackAndKeepsTheRest: Story = {
  args: { hasTurns: false },
  play: async () => {
    await leadRead()
    await userEvent.click(modeOption('adventure'))
    await userEvent.type(screen.getByTestId('definition-genre-label'), 'r')
    const bar = await saveBar()
    await waitFor(() => expect(bar).toHaveTextContent('2 unsaved changes — mode, genre'))

    // While the turns are read again nothing is known, so the edit stays under the lock.
    turnsReread.set(null)
    await waitFor(() => expect(modeOption('adventure')).toHaveAttribute('aria-disabled', 'true'))
    expect(modeOption('adventure')).toBeChecked()
    expect(bar).toHaveTextContent('2 unsaved changes — mode, genre')

    turnsReread.set(true)
    await waitFor(() => expect(modeOption('creative')).toBeChecked())
    expect(screen.getByText(MODE_LOCKED)).toBeVisible()
    await waitFor(() => expect(bar).toHaveTextContent('1 unsaved change — genre'))
    expect(screen.getByTestId('definition-genre-label')).toHaveValue('Noirr')

    // Dropped, not hidden: the story's turns undone later don't bring it back.
    turnsReread.set(false)
    await waitFor(() => expect(screen.getByText(MODE_OPEN)).toBeVisible())
    expect(modeOption('creative')).toBeChecked()
    expect(bar).toHaveTextContent('1 unsaved change — genre')
  },
}

export const RefusesASwitchThatNeedsALead: Story = {
  args: { characters: withNoLead, hasTurns: false },
  play: async ({ args }) => {
    await leadRead()
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()

    await userEvent.click(modeOption('adventure'))
    expect(await screen.findByText(COPY.leadNeeded)).toBeInTheDocument()
    const bar = await saveBar()
    await waitFor(() => expect(saveButton(bar)).toBeDisabled())
    expect(within(bar).getByLabelText(LEAD_REQUIRED_ON_TAB)).toBeInTheDocument()

    await userEvent.click(modeOption('creative'))
    await sessionClean()
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()

    await userEvent.click(narrationOption('1st'))
    expect(await screen.findByText(COPY.leadNeeded)).toBeInTheDocument()
    const barAgain = await saveBar()
    await waitFor(() => expect(saveButton(barAgain)).toBeDisabled())
    expect(within(barAgain).getByLabelText(LEAD_REQUIRED_ON_TAB)).toBeInTheDocument()

    await userEvent.click(narrationOption('3rd'))
    await sessionClean()
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()
    expect(args.onCommit).not.toHaveBeenCalled()
  },
}

export const AStoryThatNeededALeadIsNeverRefusedForOne: Story = {
  args: {
    definition: { ...DEFINITION, mode: 'adventure', narration: 'second' },
    characters: withNoLead,
    leadlessBranches: fn(async () => 2),
  },
  play: async ({ args }) => {
    await leadRead()
    await userEvent.click(narrationOption('1st'))
    expect(screen.getByText(COPY.leadNeeded)).toBeInTheDocument()
    const bar = await saveBar()
    expect(saveButton(bar)).toBeEnabled()

    await userEvent.click(saveButton(bar))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent("Changes the AI's prose voice from the next turn forward.")
    expect(dialog).not.toHaveTextContent('no lead')
    expect(args.leadlessBranches).not.toHaveBeenCalled()

    await userEvent.click(screen.getByTestId('confirm-save-anyway'))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({ definition: { narration: 'first' } }),
    )
    await sessionClean()
    expect(narrationOption('1st')).toBeChecked()
  },
}

export const AuthoringAidsFollowTheDraftMode: Story = {
  args: { hasTurns: false },
  play: async () => {
    const modes = await screen.findByRole('switch', { name: COPY.composerModes })
    expect(modes).toHaveAttribute('aria-disabled', 'true')
    expect(wrapFirst()).toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(modeOption('adventure'))
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: COPY.composerModes })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    )
    expect(wrapFirst()).not.toHaveAttribute('aria-disabled', 'true')
    // One change: the aids keep their values, so their section stays clean.
    expect(await saveBar()).toHaveTextContent('1 unsaved change — mode')
  },
}

export const ListsItsFieldsBeforeAuthoringAids: Story = {
  args: { hasTurns: false },
  play: async () => {
    await userEvent.click(await screen.findByRole('switch', { name: COPY.suggestions }))
    await userEvent.click(modeOption('adventure'))
    const bar = await saveBar()
    await waitFor(() => expect(bar).toHaveTextContent('2 unsaved changes — mode, suggestions'))
  },
}

export const ConfirmNamesTheNarrationAndTheOtherBranches: Story = {
  args: { leadlessBranches: fn(async () => 2) },
  play: async ({ args }) => {
    await leadRead()
    // Read only once the draft starts needing a lead.
    expect(args.leadlessBranches).not.toHaveBeenCalled()

    await userEvent.click(narrationOption('1st'))
    await userEvent.click(saveButton(await saveBar()))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        '2 other branches have no lead. Each needs one before its next turn.',
      ),
    )
    const text = dialog.textContent ?? ''
    expect(text).toContain('from the next turn forward.')
    expect(text.indexOf('2 other branches')).toBeGreaterThan(
      text.indexOf('from the next turn forward.'),
    )
    expect(args.leadlessBranches).toHaveBeenCalledWith('s1', 'b1')
    expect(args.onCommit).not.toHaveBeenCalled()

    await userEvent.click(screen.getByTestId('confirm-save-anyway'))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({ definition: { narration: 'first' } }),
    )
    await dialogGone()
    await sessionClean()
    expect(narrationOption('1st')).toBeChecked()
    expect(args.onCommit).toHaveBeenCalledTimes(1)
  },
}

export const ConfirmNamesASingleOtherBranch: Story = {
  args: { leadlessBranches: fn(async () => 1) },
  play: async () => {
    await leadRead()
    await userEvent.click(narrationOption('1st'))
    await userEvent.click(saveButton(await saveBar()))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        '1 other branch has no lead. It needs one before its next turn.',
      ),
    )
  },
}

export const ConfirmNamesTheNarrationAndSavesIt: Story = {
  play: async ({ args }) => {
    await leadRead()
    await userEvent.click(narrationOption('1st'))
    const bar = await saveBar()
    expect(bar).toHaveTextContent('1 unsaved change — narration')
    await userEvent.click(saveButton(bar))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      "Changes the AI's prose voice from the next turn forward.",
    )
    await userEvent.click(screen.getByTestId('confirm-save-anyway'))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({ definition: { narration: 'first' } }),
    )
    await sessionClean()
    expect(narrationOption('1st')).toBeChecked()
  },
}

export const ConfirmHasNoLineWithALeadOnEveryBranch: Story = {
  play: async ({ args }) => {
    await leadRead()
    await userEvent.click(narrationOption('1st'))
    await waitFor(() => expect(args.leadlessBranches).toHaveBeenCalledTimes(1))
    await userEvent.click(saveButton(await saveBar()))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('from the next turn forward.')
    expect(dialog).not.toHaveTextContent('no lead')
  },
}

export const ARefusedModeStillLetsTheUserLeave: Story = {
  args: { characters: withNoLead, hasTurns: false },
  play: async ({ args }) => {
    await leadRead()
    await userEvent.click(modeOption('adventure'))
    await saveBar()

    await userEvent.click(screen.getByRole('button', { name: 'Request leave' }))
    const asked = await screen.findByRole('alertdialog')
    await waitFor(() => expect(asked).toHaveTextContent(LEAD_REQUIRED_ON_TAB))
    expect(within(asked).getByRole('button', { name: t('unsavedChanges.save') })).toBeDisabled()
    await userEvent.click(within(asked).getByRole('button', { name: t('cancel') }))
    await dialogGone()
    expect(args.onLeave).not.toHaveBeenCalled()
    expect(modeOption('adventure')).toBeChecked()

    await userEvent.click(screen.getByRole('button', { name: 'Request leave' }))
    const askedAgain = await screen.findByRole('alertdialog')
    await userEvent.click(
      within(askedAgain).getByRole('button', { name: t('unsavedChanges.discard') }),
    )
    await waitFor(() => expect(args.onLeave).toHaveBeenCalledTimes(1))
    await dialogGone()
    expect(modeOption('creative')).toBeChecked()
    expect(args.onCommit).not.toHaveBeenCalled()
  },
}

let leadReadFails = false

export const AFailedLeadReadComesBackWithItsReason: Story = {
  args: {
    hasTurns: false,
    characters: async () => {
      if (leadReadFails) throw new Error('the read failed')
      return [KAEL]
    },
  },
  beforeEach: () => {
    leadReadFails = true
  },
  play: async () => {
    expect(await screen.findByText(COPY.leadFailed)).toBeInTheDocument()
    await userEvent.click(modeOption('adventure'))
    const bar = await saveBar()
    // Nobody knows yet whether the branch has a lead: the action is what refuses.
    expect(saveButton(bar)).toBeEnabled()
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()

    leadReadFails = false
    await userEvent.click(screen.getByRole('button', { name: COPY.leadRetry }))
    await leadRead()
    expect(screen.queryByText(COPY.leadFailed)).not.toBeInTheDocument()
    expect(await screen.findByText(COPY.leadNeeded)).toBeInTheDocument()
    await waitFor(() => expect(saveButton(bar)).toBeDisabled())
    expect(within(bar).getByLabelText(LEAD_REQUIRED_ON_TAB)).toBeInTheDocument()
  },
}

export const OffersNoLeadWhileTheStoredStoryNeedsNone: Story = {
  args: { hasTurns: false },
  play: async () => {
    await leadRead()
    // The draft needs a lead now; the unset reads the stored definition, which doesn't.
    await userEvent.click(modeOption('adventure'))
    await userEvent.click(leadButton())
    expect(await screen.findByRole('option', { name: COPY.leadNone })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Mira/ })).toBeInTheDocument()
  },
}

export const HidesNoLeadOverAStoredStoryThatNeedsOne: Story = {
  args: {
    definition: { ...DEFINITION, mode: 'adventure', narration: 'second' },
    hasTurns: false,
  },
  play: async () => {
    await leadRead()
    await userEvent.click(leadButton())
    expect(await screen.findByRole('option', { name: /Mira/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: COPY.leadNone })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await listGone()

    await userEvent.click(modeOption('creative'))
    await userEvent.click(narrationOption('3rd'))
    await userEvent.click(leadButton())
    expect(await screen.findByRole('option', { name: /Mira/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: COPY.leadNone })).not.toBeInTheDocument()
  },
}

export const HidesNoLeadOverAStoredFirstPersonStory: Story = {
  args: { definition: { ...DEFINITION, mode: 'creative', narration: 'first' } },
  play: async () => {
    await leadRead()
    await userEvent.click(leadButton())
    expect(await screen.findByRole('option', { name: /Mira/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: COPY.leadNone })).not.toBeInTheDocument()
  },
}

export const SavesTheSettingTrimmedWithoutAsking: Story = {
  play: async ({ args }) => {
    const setting = await screen.findByTestId('definition-setting')
    await userEvent.type(setting, ' ')
    expect(setting).toHaveValue('A harbour city that never dried out. ')
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()

    await userEvent.type(setting, 'Fog.  ')
    const bar = await saveBar()
    expect(bar).toHaveTextContent('1 unsaved change — setting')
    await userEvent.click(saveButton(bar))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        definition: { setting: 'A harbour city that never dried out. Fog.' },
      }),
    )
    await sessionClean()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(setting).toHaveValue('A harbour city that never dried out. Fog.')
  },
}

// The space alone saves as the stored text, so a save of it later would undo the other screen's.
export const ASpaceLeftInTheSettingYieldsToAnotherScreensSave: Story = {
  play: async () => {
    const setting = await screen.findByTestId('definition-setting')
    await userEvent.type(setting, ' ')
    expect(setting).toHaveValue('A harbour city that never dried out. ')

    await userEvent.click(screen.getByRole('button', { name: 'Save setting elsewhere' }))
    await waitFor(() => expect(setting).toHaveValue('The harbour is drained.'))
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const AMissingDefinition: Story = {
  args: { unreadable: { status: 'missing' } },
  play: async () => {
    expect(await screen.findByTestId('definition-state')).toHaveTextContent(
      "This story has no definition stored, so its mode, narration and content can't be edited here.",
    )
    expectNoDefinitionFields()
    // Wrap point of view still asks first, whatever the definition reads.
    expect(screen.getByTestId('generation-flagged-notice')).toBeInTheDocument()

    await userEvent.click(await leadNamed('Mira'))
    expect(await screen.findByRole('option', { name: /Mira/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: COPY.leadNone })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await listGone()

    expect(screen.getByRole('switch', { name: COPY.composerModes })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(
      screen.getByText(t('storySettings:generation.composerModesUnavailable.missing')),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: COPY.aidsMenu }))
    expect(await screen.findByRole('button', { name: COPY.reset })).toBeDisabled()
    expect(
      screen.getByText(t('storySettings:generation.resetUnavailable.missing')),
    ).toBeInTheDocument()
  },
}

export const ACorruptDefinitionWithAnUnknownMode: Story = {
  args: { unreadable: { status: 'corrupt', mode: null } },
  play: async () => {
    expect(await screen.findByTestId('definition-state')).toHaveTextContent(
      "This story's definition can't be read, so its mode, narration and content can't be edited here.",
    )
    expectNoDefinitionFields()
    await leadNamed('Mira')
    expect(screen.getByRole('switch', { name: COPY.composerModes })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(
      screen.getByText(t('storySettings:generation.composerModesUnavailable.unrecognized')),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: COPY.aidsMenu }))
    expect(await screen.findByRole('button', { name: COPY.reset })).toBeDisabled()
    expect(
      screen.getByText(t('storySettings:generation.resetUnavailable.unrecognized')),
    ).toBeInTheDocument()
  },
}

export const ACorruptDefinitionWithAReadableMode: Story = {
  args: { unreadable: { status: 'corrupt', mode: 'adventure' }, characters: withNoLead },
  play: async () => {
    await screen.findByTestId('definition-state')
    expectNoDefinitionFields()
    await leadRead()
    // The mode would need a lead, but nothing here is a draft the line could be about.
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()
    expect(screen.getByRole('switch', { name: COPY.composerModes })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await userEvent.click(screen.getByRole('button', { name: COPY.aidsMenu }))
    await userEvent.click(await screen.findByRole('button', { name: COPY.reset }))
    await screen.findByRole('alertdialog')
    await userEvent.click(screen.getByTestId('confirm-reset-categories'))
    // `cat_examine` is adventure's alone, `cat_revelation` creative's.
    expect(await screen.findByTestId('suggestion-category-label-cat_examine')).toBeInTheDocument()
    expect(screen.queryByTestId('suggestion-category-label-cat_revelation')).not.toBeInTheDocument()
  },
}

export const ADraftStoryLocksItsDefinitionAndLead: Story = {
  args: { storyStatus: 'draft', hasTurns: false },
  play: async ({ args }) => {
    const notice = await screen.findByTestId('generation-draft-notice')
    expect(notice).toHaveTextContent(
      "Drafts finish in the wizard; mode, narration, lead and story content can't change here.",
    )
    expectInOrder([notice, screen.getByRole('radiogroup', { name: COPY.mode })])
    for (const option of [modeOption('adventure'), narrationOption('1st')]) {
      expect(option).toHaveAttribute('aria-disabled', 'true')
      // The line at the top says why; a reason on the field is the run gate's alone.
      expect(option.closest('[title]')).toBeNull()
    }
    expect(screen.queryByText(MODE_OPEN)).not.toBeInTheDocument()
    expect(screen.getByTestId('definition-setting')).toHaveAttribute('readonly')
    for (const id of CONTENT_FIELDS) expect(screen.getByTestId(id)).toHaveAttribute('readonly')
    for (const name of [COPY.browse.genre, COPY.browse.tone])
      expect(screen.getByRole('button', { name })).toBeDisabled()
    expect(await leadNamed('Mira')).toBeDisabled()
    expect(screen.queryByTestId('generation-content-notice')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('switch', { name: COPY.suggestions }))
    await userEvent.click(saveButton(await saveBar()))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({ settings: { suggestionsEnabled: false } }),
    )
  },
}

export const ADraftStoryOverNoDefinition: Story = {
  args: { storyStatus: 'draft', hasTurns: false, unreadable: { status: 'missing' } },
  play: async () => {
    const notice = await screen.findByTestId('generation-draft-notice')
    expectInOrder([notice, screen.getByTestId('definition-state')])
    expect(await leadNamed('Mira')).toBeDisabled()
    expect(screen.getByRole('switch', { name: COPY.suggestions })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  },
}

export const ADraftStoryOverACorruptDefinition: Story = {
  args: {
    storyStatus: 'draft',
    hasTurns: false,
    unreadable: { status: 'corrupt', mode: 'creative' },
  },
  play: async () => {
    expect(await screen.findByTestId('generation-draft-notice')).toBeInTheDocument()
    expect(screen.getByTestId('definition-state')).toBeInTheDocument()
    expect(await leadNamed('Mira')).toBeDisabled()
  },
}

export const ARunHoldsEveryField: Story = {
  args: { blocked: true },
  play: async () => {
    const lead = await leadNamed('Mira')
    expect(lead).toBeDisabled()
    expect(lead.closest('[title]')).toHaveAttribute('title', IN_FLIGHT)
    for (const [option, reason] of [
      // The run's end wouldn't free it.
      [modeOption('adventure'), MODE_LOCKED],
      [narrationOption('1st'), IN_FLIGHT],
    ] as const) {
      expect(option).toHaveAttribute('aria-disabled', 'true')
      expect(option.closest('[title]')).toHaveAttribute('title', reason)
    }
    expect(screen.getByTestId('definition-setting')).toHaveAttribute('readonly')
    for (const id of CONTENT_FIELDS) expect(screen.getByTestId(id)).toHaveAttribute('readonly')
    // An icon button a reason holds is named by it, and Authoring aids has some of its own.
    const aids = screen.getByTestId('authoring-aids-panel')
    const presetButtons = screen
      .getAllByRole('button', { name: IN_FLIGHT })
      .filter((button) => !aids.contains(button))
    expect(presetButtons).toHaveLength(2)
    for (const button of presetButtons) expect(button).toBeDisabled()
    expect(screen.getByRole('switch', { name: COPY.suggestions })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    // The edits wait for the run; what it says about the next turn stands.
    expect(screen.getByTestId('generation-content-notice')).toBeInTheDocument()
  },
}

export const ARunHoldsWhatAnUnreadableDefinitionKeeps: Story = {
  args: { blocked: true, unreadable: { status: 'corrupt', mode: 'adventure' } },
  play: async () => {
    const lead = await leadNamed('Mira')
    const suggestions = screen.getByRole('switch', { name: COPY.suggestions })
    expect(lead).toBeDisabled()
    expect(suggestions).toHaveAttribute('aria-disabled', 'true')
    for (const held of [lead, suggestions])
      expect(held.closest('[title]')).toHaveAttribute('title', IN_FLIGHT)
  },
}

async function expectOverlaysToCloseWithTheTab(): Promise<void> {
  await leadRead()
  await userEvent.click(leadButton())
  await screen.findByRole('option', { name: /Mira/ })
  tabShown.set(false)
  await listGone()
  tabShown.set(true)
  await leadRead()
  expect(screen.queryAllByRole('option')).toHaveLength(0)

  await userEvent.click(screen.getByTestId('suggestion-category-delete-cat-combat'))
  await screen.findByRole('alertdialog')
  tabShown.set(false)
  await dialogGone()
  tabShown.set(true)
  await leadRead()
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(screen.getByTestId('suggestion-category-label-cat-combat')).toBeInTheDocument()
}

export const ClosesItsOverlaysWithTheTab: Story = { play: expectOverlaysToCloseWithTheTab }

export const ClosesItsOverlaysOverAnUnreadableDefinition: Story = {
  args: { unreadable: { status: 'missing' } },
  play: expectOverlaysToCloseWithTheTab,
}

export const RereadsTheLeadAsTheScreenRegainsFocus: Story = {
  args: { characters: fn(withALead) },
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={navigation.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  beforeEach: () => navigation.reset(true),
  play: async ({ args }) => {
    await leadNamed('Mira')
    // Once for the field and the section alike.
    expect(args.characters).toHaveBeenCalledTimes(1)
    expect(args.characters).toHaveBeenCalledWith('b1')
    navigation.emit('focus')
    await waitFor(() => expect(args.characters).toHaveBeenCalledTimes(2))
  },
}

export const APresetAsksOnlyOverTypedText: Story = {
  play: async ({ args }) => {
    const label = await screen.findByTestId('definition-genre-label')
    expect(label).toHaveValue('Noir')

    // Over saved text, whose Discard brings it back.
    await pickPreset('genre', 'Space opera')
    await waitFor(() => expect(label).toHaveValue('Space opera'))
    expect(proseOf('genre')).toMatch(/^This is space opera\./)

    // Over another preset's own text.
    await pickPreset('genre', 'Epic fantasy')
    await waitFor(() => expect(label).toHaveValue('Epic fantasy'))
    expect(proseOf('genre')).toMatch(/^This is epic fantasy\./)

    // Over typed text, which nothing could bring back.
    await userEvent.type(label, ' of mine')
    await pickPreset('genre', 'Cozy fantasy')
    const asked = await screen.findByRole('alertdialog')
    expect(asked).toHaveTextContent('Replace genre with "Cozy fantasy"?')
    await userEvent.click(within(asked).getByRole('button', { name: 'Cancel' }))
    await dialogGone()
    expect(label).toHaveValue('Epic fantasy of mine')
    expect(proseOf('genre')).toMatch(/^This is epic fantasy\./)

    await pickPreset('genre', 'Cozy fantasy')
    await screen.findByRole('alertdialog')
    await userEvent.click(screen.getByTestId('confirm-replace-preset'))
    await dialogGone()
    expect(label).toHaveValue('Cozy fantasy')
    expect(proseOf('genre')).toMatch(/^This is cozy fantasy\./)

    // Over a blank field.
    await userEvent.clear(label)
    await userEvent.clear(screen.getByTestId('definition-genre-body'))
    await pickPreset('genre', 'Noir')
    await waitFor(() => expect(label).toHaveValue('Noir'))
    expect(proseOf('genre')).toMatch(/^This is noir\./)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(args.onCommit).not.toHaveBeenCalled()
  },
}

export const ATonePresetSavesToneAlone: Story = {
  play: async ({ args }) => {
    const label = await screen.findByTestId('definition-tone-label')
    await pickPreset('tone', 'Warm and hopeful')
    await waitFor(() => expect(label).toHaveValue('Warm and hopeful'))
    // Over an unsaved preset of tone's own catalog.
    await pickPreset('tone', 'Wry and irreverent')
    await waitFor(() => expect(label).toHaveValue('Wry and irreverent'))
    expect(screen.getByTestId('definition-genre-label')).toHaveValue('Noir')
    expect(proseOf('genre')).toBe('Rain, debt, and bad options.')

    const bar = await saveBar()
    expect(bar).toHaveTextContent('1 unsaved change — tone')
    await userEvent.click(saveButton(bar))
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        definition: {
          tone: {
            label: 'Wry and irreverent',
            promptBody: expect.stringMatching(/^Write with wry, irreverent humor/),
          },
        },
      }),
    )
    await sessionClean()
    // The story has turns, but content isn't flagged.
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await userEvent.type(screen.getByTestId('definition-tone-body'), ' Mine.')
    await pickPreset('tone', 'Warm and hopeful')
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'Replace tone with "Warm and hopeful"?',
    )
  },
}

export const ARunStartedUnderTheConfirmHoldsReplace: Story = {
  play: async () => {
    const label = await screen.findByTestId('definition-genre-label')
    await userEvent.type(label, ' of mine')
    await pickPreset('genre', 'Cozy fantasy')
    const asked = await screen.findByRole('alertdialog')
    const replace = screen.getByTestId('confirm-replace-preset')
    expect(replace).toBeEnabled()
    replace.focus()
    expect(replace).toHaveFocus()

    runStarted.set(true)
    await waitFor(() => expect(replace).toBeDisabled())
    expect(replace.closest('[title]')).toHaveAttribute('title', IN_FLIGHT)
    // The focused button disabling drops focus to the page; the dialog takes it back.
    await waitFor(() => expect(replace).not.toHaveFocus())
    await waitFor(() => expect(asked.contains(document.activeElement)).toBe(true))
    await userEvent.click(within(asked).getByRole('button', { name: 'Cancel' }))
    await dialogGone()
    expect(label).toHaveValue('Noir of mine')
  },
}

let landSave = () => {}

export const KeepsWhatIsTypedWhileASaveIsOut: Story = {
  args: {
    onCommit: fn(
      () =>
        new Promise<void>((resolve) => {
          landSave = resolve
        }),
    ),
  },
  play: async ({ args }) => {
    const label = await screen.findByTestId('definition-genre-label')
    await userEvent.type(label, ' blues')
    const bar = await saveBar()
    await userEvent.click(saveButton(bar))
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(1))
    await userEvent.type(label, ', again')
    expect(saveButton(bar)).toBeDisabled()

    landSave()
    await waitFor(() => expect(saveButton(bar)).toBeEnabled())
    expect(label).toHaveValue('Noir blues, again')
    expect(bar).toHaveTextContent('1 unsaved change — genre')

    await userEvent.click(saveButton(bar))
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(2))
    expect(args.onCommit).toHaveBeenNthCalledWith(1, {
      definition: { genre: { label: 'Noir blues', promptBody: 'Rain, debt, and bad options.' } },
    })
    expect(args.onCommit).toHaveBeenNthCalledWith(2, {
      definition: {
        genre: { label: 'Noir blues, again', promptBody: 'Rain, debt, and bad options.' },
      },
    })
    landSave()
    await sessionClean()
    expect(label).toHaveValue('Noir blues, again')
  },
}

export const ClosesThePresetsAndTheirConfirmWithTheTab: Story = {
  play: async () => {
    const label = await screen.findByTestId('definition-genre-label')
    for (const field of ['genre', 'tone'] as const) {
      await userEvent.click(screen.getByRole('button', { name: COPY.browse[field] }))
      await screen.findAllByRole('option')
      tabShown.set(false)
      await listGone()
      tabShown.set(true)
      await waitFor(() =>
        expect(screen.getByRole('button', { name: COPY.browse[field] })).toBeEnabled(),
      )
      expect(screen.queryAllByRole('option')).toHaveLength(0)
    }

    await userEvent.type(label, ' of mine')
    await pickPreset('genre', 'Cozy fantasy')
    await screen.findByRole('alertdialog')
    tabShown.set(false)
    await dialogGone()
    tabShown.set(true)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: COPY.browse.genre })).toBeEnabled(),
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(label).toHaveValue('Noir of mine')
  },
}

const boxOf = (element: HTMLElement) => element.getBoundingClientRect()

/** The label from the column's start and the button at its end, over prose as wide as the column. */
async function expectLabelAndButtonOnOneLine(field: 'genre' | 'tone'): Promise<void> {
  await waitFor(() => {
    const label = boxOf(screen.getByTestId(`definition-${field}-label`))
    const button = boxOf(screen.getByRole('button', { name: COPY.browse[field] }))
    const prose = boxOf(screen.getByTestId(`definition-${field}-body`))
    expect(label.top).toBeLessThan(button.bottom)
    expect(button.top).toBeLessThan(label.bottom)
    expect(label.left).toBeCloseTo(prose.left, 0)
    expect(button.right).toBeCloseTo(prose.right, 0)
    const gap = button.left - label.right
    expect(gap).toBeGreaterThan(0)
    // Grown up to the button, not stopped at a width of its own.
    expect(gap).toBeLessThanOrEqual(8)
  })
}

export const ThePresetButtonEndsTheLabelsLine: Story = {
  play: async () => {
    await waitForTier('desktop')
    await expectLabelAndButtonOnOneLine('genre')
    await expectLabelAndButtonOnOneLine('tone')
  },
}

export const ThePresetButtonEndsTheLabelsLineOnAPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  play: async () => {
    await waitForTier('phone')
    await expectLabelAndButtonOnOneLine('genre')
    await expectLabelAndButtonOnOneLine('tone')
  },
}

/** Every axis cell holds both its lines whole, and a row's cells are level. */
function expectAxisCellsToHoldTheirText(): void {
  const rows = [
    [COPY.mode, Object.values(MODE_LINES)],
    [COPY.narration, Object.values(NARRATION_LINES)],
  ] as const
  for (const [name, lines] of rows) {
    const group = screen.getByRole('radiogroup', { name })
    const cells = within(group).getAllByRole('radio')
    expect(cells).toHaveLength(lines.length)
    expect(new Set(cells.map((cell) => boxOf(cell).height)).size).toBe(1)
    expect(boxOf(group).right).toBeLessThanOrEqual(window.innerWidth)
    // The group hides its overflow, so a cell past its edge is cut off.
    expect(boxOf(cells[cells.length - 1]!).right).toBeLessThanOrEqual(boxOf(group).right)
    for (const [i, pair] of lines.entries()) {
      const cell = cells[i]!
      expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
      const outer = boxOf(cell)
      for (const line of pair) {
        const text = within(cell).getByText(line)
        expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
        const inner = boxOf(text)
        expect(inner.left).toBeGreaterThanOrEqual(outer.left)
        expect(inner.right).toBeLessThanOrEqual(outer.right)
        expect(inner.top).toBeGreaterThanOrEqual(outer.top)
        expect(inner.bottom).toBeLessThanOrEqual(outer.bottom)
      }
    }
  }
}

const PHONE_360 = { viewport: { value: 'phone360' } }

export const TheAxesFitA360PxPhone: Story = {
  globals: PHONE_360,
  play: async () => {
    await waitForTier('phone')
    await waitFor(expectAxisCellsToHoldTheirText)
  },
}

// Stands in for Android's font size setting, which enlarges text and its line and nothing else:
// RN Web draws no text larger, whatever `fontScale` reads.
function enlargeText(scale: number): void {
  const drawn = Array.from(document.body.querySelectorAll<HTMLElement>('*'))
    .filter((node) =>
      Array.from(node.childNodes).some((child) => child.nodeType === Node.TEXT_NODE),
    )
    .map((node) => {
      const { fontSize, lineHeight } = getComputedStyle(node)
      return { node, fontSize: parseFloat(fontSize), lineHeight: parseFloat(lineHeight) }
    })
  for (const { node, fontSize, lineHeight } of drawn) {
    node.style.fontSize = `${fontSize * scale}px`
    if (!Number.isNaN(lineHeight)) node.style.lineHeight = `${lineHeight * scale}px`
  }
}

export const TheAxesFitAPhoneAtLargeFont: Story = {
  globals: PHONE_360,
  play: async () => {
    await waitForTier('phone')
    await leadRead()
    enlargeText(1.3)
    const line = within(modeOption('adventure')).getByText(MODE_LINES.adventure[1])
    expect(getComputedStyle(line).fontSize).toBe('15.6px')
    await waitFor(expectAxisCellsToHoldTheirText)
  },
}
