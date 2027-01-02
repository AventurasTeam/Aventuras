import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { expectCheckInside, findSelectedOption } from '@/components/ui/selected-check-probe'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  BranchLeadReadProvider,
  useBranchLead,
  type BranchLeadReads,
} from '@/hooks/use-branch-lead'
import { currentStoryStore, generationStore, leadPickerStore, type RunState } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'
import type { DbBridge } from '@/types/db-bridge'

import { LeadPickerHost } from './lead-picker-host'
import { branch, character, holdWrites, leadBridge, READS, seed } from './lead-story-fixtures'

const BRANCH = 'b1'
// CI runs plays several times slower than local, and a phone Sheet's exit alone outlasts a second.
const WAIT = { timeout: 6000 }

const CAST = [
  character('char_mira', 'Mira'),
  character('char_kael_old', 'Kael', { createdAt: 1 }),
  character('char_kael_new', 'Kael', { createdAt: 2 }),
  character('char_sage', 'The Ashen Sage', { status: 'staged' }),
  character('char_vorne', 'Vorne', { status: 'retired' }),
]

const readCharacters = fn<BranchLeadReads['characters']>()
const HOST_READS: BranchLeadReads = {
  ...READS,
  characters: (branchId) => readCharacters(branchId),
}

function install(bridge: DbBridge): () => void {
  const previous = window.aventurasDb
  window.aventurasDb = bridge
  return () => {
    window.aventurasDb = previous
  }
}

let toasts: readonly ToastItem[] = []
const shownToasts = () => toasts.map(({ severity, message }) => [severity, message])

const meta: Meta<typeof LeadPickerHost> = {
  title: 'Compounds/Entity/LeadPickerHost',
  component: LeadPickerHost,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <BranchLeadReadProvider value={HOST_READS}>
        {/* min-h-screen: the phone Sheet sizes against the story root, in the app the window. */}
        <View className="min-h-screen">
          <TierMark />
          <Story />
        </View>
      </BranchLeadReadProvider>
    ),
  ],
  beforeEach: () => {
    leadPickerStore.__reset()
    generationStore.__reset()
    // No story is open: the host takes any branch.
    currentStoryStore.__reset()
    toastStore.__reset()
    seed(CAST, 'char_mira')
    readCharacters.mockReset().mockImplementation(READS.characters)
    const uninstall = install(leadBridge())
    const unsubscribe = toastStore.subscribe((next) => {
      toasts = next
    })
    return () => {
      unsubscribe()
      uninstall()
      leadPickerStore.__reset()
      generationStore.__reset()
    }
  },
}
export default meta
type Story = StoryObj<typeof LeadPickerHost>

/** The dialog, once it shows; its rows may still be on their way. */
async function openPicker(): Promise<HTMLElement> {
  leadPickerStore.openLeadPicker({ branchId: BRANCH })
  const picker = await screen.findByRole('dialog', { name: 'Set lead character' }, WAIT)
  // The Dialog fades in from transparent.
  await waitFor(() => expect(picker).toBeVisible(), WAIT)
  return picker
}

async function openRows(): Promise<{ picker: HTMLElement; rows: HTMLElement[] }> {
  const picker = await openPicker()
  return { picker, rows: await within(picker).findAllByRole('option', {}, WAIT) }
}

const pickerGone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)

const textOf = (rows: HTMLElement[]) => rows.map((row) => row.textContent)

export const ListsTheActiveCastAndMarksTheLead: Story = {
  play: async () => {
    await waitForTier('desktop')
    const { picker, rows } = await openRows()
    // With no trigger a popover has the same role and name, but no title and a box off the screen.
    expect(within(picker).getByText('Set lead character')).toBeVisible()
    const box = picker.getBoundingClientRect()
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
    expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    expect(readCharacters).toHaveBeenCalledWith(BRANCH)
    // Neither the staged nor the retired character, and no way to clear the lead.
    expect(textOf(rows)).toEqual(['Kael', 'Kael', 'Mira'])
    const marked = await findSelectedOption()
    expect(marked).toHaveTextContent('Mira')
    await expectCheckInside(marked)

    const search = within(picker).getByRole('combobox')
    await userEvent.type(search, 'mi')
    await waitFor(() => expect(textOf(within(picker).getAllByRole('option'))).toEqual(['Mira']))
    await userEvent.type(search, 'zz')
    expect(await within(picker).findByText('No matching entities.')).toBeVisible()
  },
}

// The host stays mounted past a close and filters by its own copy of the query.
export const ReopensOnTheWholeCastAfterASearch: Story = {
  play: async () => {
    await waitForTier('desktop')
    const { picker } = await openRows()
    await userEvent.type(within(picker).getByRole('combobox'), 'mi')
    await waitFor(() => expect(textOf(within(picker).getAllByRole('option'))).toEqual(['Mira']))
    await userEvent.keyboard('{Escape}')
    await pickerGone()

    const { rows } = await openRows()
    expect(textOf(rows)).toEqual(['Kael', 'Kael', 'Mira'])
  },
}

export const ARetiredLeadIsStillListed: Story = {
  beforeEach: () =>
    seed(
      [
        character('char_sable', 'Sable', { status: 'retired' }),
        character('char_kael', 'Kael'),
        character('char_vorne', 'Vorne', { status: 'retired' }),
      ],
      'char_sable',
    ),
  play: async () => {
    await waitForTier('desktop')
    const { rows } = await openRows()
    expect(rows).toHaveLength(2)
    const marked = await findSelectedOption()
    expect(within(marked).getByText('Sable')).toBeVisible()
    expect(within(marked).getByText('retired')).toBeVisible()
  },
}

/** Two rows share a name: the one pressed is the one set. */
export const SetsTheRowPressed: Story = {
  play: async () => {
    await waitForTier('desktop')
    const { rows } = await openRows()
    await userEvent.click(rows[1]!)

    expect(leadPickerStore.getState().request).toBeNull()
    await waitFor(() => expect(shownToasts()).toEqual([['success', 'Kael is now the lead.']]), WAIT)
    expect(branch.writes).toEqual(['char_kael_new'])
    await pickerGone()
  },
}

export const PhoneSetsOnceAndLeavesWithItsRows: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    // First: a list that is open as the tier changes to phone closes by design.
    await waitForTier('phone')
    const { rows } = await openRows()
    await userEvent.click(rows[1]!)
    expect(leadPickerStore.getState().request).toBeNull()

    // The Sheet is still on its way out.
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(screen.queryByRole('listbox', { hidden: true })).not.toBeNull()

    // With the write landed, a press on another row of the leaving Sheet must still set nothing.
    await waitFor(() => expect(toasts).toHaveLength(1), WAIT)
    fireEvent.click(rows[0]!)
    await pickerGone()
    expect(branch.writes).toEqual(['char_kael_new'])
    expect(shownToasts()).toEqual([['success', 'Kael is now the lead.']])
  },
}

/** The pick closes the list and then writes, which must not dim the Sheet on its way out. */
export const PhoneLeavingRowsStayLit: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    await waitForTier('phone')
    const release = holdWrites()
    try {
      await userEvent.click((await openRows()).rows[1]!)
      // No wait: the rows read here are the leaving Sheet's, with the write still out.
      expectEnabled(screen.getAllByRole('option', { hidden: true }))
    } finally {
      release()
    }
    // Landed before the next story reseeds the branch.
    await waitFor(() => expect(branch.writes).toEqual(['char_kael_new']), WAIT)
    await pickerGone()
  },
}

const CROWD = Array.from({ length: 80 }, (_, i) =>
  character(`char_${i + 1}`, `Extra ${String(i + 1).padStart(2, '0')}`),
)

/** Stands for the Actions menu, which has read the branch before its entry can be pressed. */
function MenusRead() {
  return useBranchLead(BRANCH).status === 'ready' ? <View testID="menus-read" /> : null
}

export const OpensScrolledToTheLead: Story = {
  beforeEach: () => seed(CROWD, 'char_60'),
  render: () => (
    <>
      <MenusRead />
      <LeadPickerHost />
    </>
  ),
  play: async () => {
    await waitForTier('desktop')
    await screen.findByTestId('menus-read', {}, WAIT)
    const picker = await openPicker()
    // Retried: the virtualizer settles over several frames.
    await waitFor(async () => {
      const list = within(picker).getByRole('listbox').getBoundingClientRect()
      const marked = within(picker).getByRole('option', { selected: true })
      const row = marked.getBoundingClientRect()
      await expect(marked).toHaveTextContent('Extra 60')
      await expect(row.top).toBeGreaterThanOrEqual(list.top)
      await expect(row.bottom).toBeLessThanOrEqual(list.bottom)
    }, WAIT)
  },
}

export const PickingTheLeadWritesNothing: Story = {
  play: async () => {
    await waitForTier('desktop')
    const { rows } = await openRows()
    await userEvent.click(rows[2]!)
    await pickerGone()
    // Long enough for a write to have asked the database, and its toast to show.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(branch.writes).toEqual([])
    expect(shownToasts()).toEqual([])
  },
}

/** As `leadBridge`, but the row picked was retired after the list was read. */
function retiredSinceTheRead(): DbBridge {
  const bridge = leadBridge()
  return {
    ...bridge,
    query: async (sql, params, method) => {
      const answer = await bridge.query(sql, params, method)
      const asksForTheRow = !sql.includes('from "branches"') && !sql.includes('"is_lead" = ?')
      return asksForTheRow ? { rows: [['character', 'retired']] } : answer
    },
  }
}

export const ARefusedPickSaysWhy: Story = {
  beforeEach: () => install(retiredSinceTheRead()),
  play: async () => {
    await waitForTier('desktop')
    const { rows } = await openRows()
    await userEvent.click(rows[0]!)
    await pickerGone()
    await waitFor(
      () => expect(shownToasts()).toEqual([['error', 'Only an active character can be the lead.']]),
      WAIT,
    )
    expect(branch.writes).toEqual([])
  },
}

const TURN: RunState = {
  runId: 'run_turn',
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_turn',
  storyId: 'story_open',
  branchId: 'br_open',
  abortController: new AbortController(),
  currentPhase: 'narrative',
  intermediates: {},
  terminal: Promise.resolve(),
  resolveTerminal: () => {},
}
const IN_FLIGHT = 'Generation is in flight. Cancel to edit.'
const HELD = "A re-run couldn't be undone. Restart the app to restore its chapter's close."

function expectEnabled(rows: HTMLElement[]) {
  expect(rows).toHaveLength(3)
  for (const row of rows) expect(row).not.toHaveAttribute('aria-disabled', 'true')
}

function expectDisabled(rows: HTMLElement[], reason: string) {
  expect(rows).toHaveLength(3)
  for (const row of rows) {
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(within(row).getByTitle(reason)).toBeInTheDocument()
    // The line under the name is native's; on web the tooltip says it.
    expect(within(row).queryByText(reason)).toBeNull()
  }
}

/** principles.md → Edit restrictions: a run anywhere holds every edit; its end frees them live. */
export const ARunDisablesEveryRow: Story = {
  beforeEach: () => generationStore.startRun(TURN),
  play: async () => {
    await waitForTier('desktop')
    const { picker, rows } = await openRows()
    expectDisabled(rows, IN_FLIGHT)
    // The reason adds a box of its own around the row's content.
    await expectCheckInside(await findSelectedOption())

    fireEvent.click(rows[0]!)
    await waitFor(() => expect(within(picker).getByRole('combobox')).toHaveFocus())
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(leadPickerStore.getState().request).toEqual({ branchId: BRANCH })

    generationStore.finishRun(TURN.runId)
    await waitFor(() => expectEnabled(within(picker).getAllByRole('option')), WAIT)
    expect(within(picker).queryByTitle(IN_FLIGHT)).toBeNull()
    expect(branch.writes).toEqual([])
  },
}

/** A hold is its branch's alone. The second request replaces the first while it is open. */
export const AHeldBranchDisablesItsOwnRows: Story = {
  beforeEach: () => {
    generationStore.startRun({
      ...TURN,
      runId: 'run_rerun',
      kind: 'chapter-close',
      interruptible: 'rerun',
      branchId: BRANCH,
    })
    generationStore.abortRun('run_rerun', 'failed', { unreversed: true })
  },
  play: async () => {
    await waitForTier('desktop')
    expectDisabled((await openRows()).rows, HELD)

    leadPickerStore.openLeadPicker({ branchId: 'br_free' })
    await waitFor(() => expect(readCharacters).toHaveBeenLastCalledWith('br_free'), WAIT)
    await waitFor(() => expectEnabled(screen.getAllByRole('option')), WAIT)
  },
}

/** The write drops a second press and says nothing, so a list opened over one offers no row. */
export const AWriteStillOutDisablesEveryRow: Story = {
  play: async () => {
    await waitForTier('desktop')
    const release = holdWrites()
    try {
      await userEvent.click((await openRows()).rows[0]!)
      await pickerGone()

      const { picker, rows } = await openRows()
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row).toHaveAttribute('aria-disabled', 'true')
        // No run holds the branch, so there is no reason to give.
        expect(row.querySelector('[title]')).toBeNull()
      }

      release()
      await waitFor(() => expectEnabled(within(picker).getAllByRole('option')), WAIT)
      expect(branch.writes).toEqual(['char_kael_old'])
    } finally {
      // A write left out keeps the branch's lead lock, which every later story waits on.
      release()
    }
  },
}

/** A write out is its branch's alone: another story's picker stays free. */
export const AWriteStillOutLeavesAnotherBranchFree: Story = {
  play: async () => {
    await waitForTier('desktop')
    const release = holdWrites()
    try {
      await userEvent.click((await openRows()).rows[0]!)
      await pickerGone()

      leadPickerStore.openLeadPicker({ branchId: 'br_free' })
      await waitFor(() => expect(readCharacters).toHaveBeenLastCalledWith('br_free'), WAIT)
      await waitFor(() => expectEnabled(screen.getAllByRole('option')), WAIT)
    } finally {
      release()
    }
    // Landed before the next story reseeds the branch.
    await waitFor(() => expect(branch.writes).toEqual(['char_kael_old']), WAIT)
  },
}

export const OpeningReadsTheBranchAgain: Story = {
  play: async () => {
    await waitForTier('desktop')
    expect((await openRows()).rows).toHaveLength(3)
    await userEvent.keyboard('{Escape}')
    await pickerGone()
    expect(leadPickerStore.getState().request).toBeNull()

    seed([...CAST, character('char_wren', 'Wren')], 'char_mira')
    const picker = await openPicker()
    expect(await within(picker).findByRole('option', { name: /Wren/ }, WAIT)).toBeVisible()
  },
}

export const SaysWhenNoCharacterIsActive: Story = {
  beforeEach: () => seed([character('char_sage', 'The Ashen Sage', { status: 'staged' })], null),
  play: async () => {
    await waitForTier('desktop')
    const picker = await openPicker()
    const copy = 'No character is active on this branch.'
    expect(await within(picker).findByText(copy, {}, WAIT)).toBeVisible()
    expect(within(picker).queryByRole('option')).toBeNull()
  },
}

export const SaysThatItIsReading: Story = {
  beforeEach: () => {
    readCharacters.mockImplementation(() => new Promise(() => {}))
  },
  play: async () => {
    await waitForTier('desktop')
    const picker = await openPicker()
    expect(within(picker).getByText("Reading this branch's characters…")).toBeVisible()
  },
}

export const SaysThatTheReadFailed: Story = {
  beforeEach: () => {
    readCharacters.mockRejectedValue(new Error('disk I/O error'))
  },
  play: async () => {
    await waitForTier('desktop')
    const picker = await openPicker()
    const copy = "Couldn't read this branch's characters."
    expect(await within(picker).findByText(copy, {}, WAIT)).toBeVisible()
  },
}
