import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import type { SuggestionCategory } from '@/lib/db'
import { t } from '@/lib/i18n'
import { generationStore, type RunState, type TxState } from '@/lib/stores'

import { suggestionRefreshHoldReason, suggestionStripLocked } from './suggestion-refresh-gate'
import { SuggestionStrip } from './suggestion-strip'

const categories: SuggestionCategory[] = [
  {
    id: 'action',
    label: 'Action',
    promptHint: 'a physical beat',
    color: 'blue',
    enabled: true,
    order: 0,
  },
  {
    id: 'dialogue',
    label: 'Dialogue',
    promptHint: 'spoken words',
    color: 'green',
    enabled: true,
    order: 1,
  },
  {
    id: 'examine',
    label: 'Examine',
    promptHint: 'inspect something',
    color: 'indigo',
    enabled: true,
    order: 2,
  },
]

const chips = [
  {
    categoryId: 'action',
    text: 'You brace a shoulder against the vault door and shove until the hinges groan.',
  },
  {
    categoryId: 'dialogue',
    text: '"Whatever is behind this door," you say, "it has been waiting a long time."',
  },
  {
    categoryId: 'examine',
    text: 'You crouch to read the tally marks scratched into the stone beside the frame.',
  },
]

const meta = {
  title: 'Compounds/Reader/SuggestionStrip',
  component: SuggestionStrip,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: {
    phase: 'idle',
    collapsed: false,
    chips,
    categories,
    onTapChip: fn(),
    onRefresh: fn(),
    onCancel: fn(),
    onToggleCollapsed: fn(),
  },
} satisfies Meta<typeof SuggestionStrip>

export default meta
type Story = StoryObj<typeof meta>

const SET_WINDOW = t('reader:systemEntry.setWindow')
const RETRY = t('reader:suggestions.retry')

export const Visible: Story = {}

/** Re-roll over an existing stack: spinner rides on top, outgoing chips stay put. */
export const Loading: Story = { args: { phase: 'loading' } }

/** Generate pressed from empty-state: busy before any chip exists. */
export const LoadingEmpty: Story = { args: { phase: 'loading', chips: [] } }

/** A failed re-roll keeps the chips it failed to replace — they are still tappable. */
export const Error: Story = {
  args: { phase: 'error', errorMessage: 'The model returned no usable suggestions.' },
}

/** First-ever generate failed: nothing to preserve, so the notice stands alone. */
export const ErrorEmpty: Story = {
  args: { phase: 'error', chips: [], errorMessage: "Couldn't generate suggestions." },
}

/** A deterministic config failure: Retry would never succeed, so the fix replaces it. */
export const ErrorNeedsProfile: Story = {
  args: {
    phase: 'error',
    errorMessage: 'The suggestion agent has no profile assigned.',
    errorFix: { label: 'Assign profile', onPress: fn() },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Assign profile' }))
    await waitFor(() => expect(args.errorFix?.onPress).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: RETRY })).not.toBeInTheDocument()
  },
}

/** A window failure can succeed once the window changes: `Set window` sits beside Retry. */
export const ErrorWindowKeepsRetry: Story = {
  args: {
    phase: 'error',
    errorMessage:
      "The suggestion model's reply was cut off where the prompt and reply filled the model's 8,192-token window.",
    errorAside: { label: SET_WINDOW, onPress: fn() },
  },
  play: async ({ args }) => {
    const setWindow = screen.getByRole('button', { name: SET_WINDOW })
    const retry = screen.getByRole('button', { name: RETRY })
    const aside = setWindow.getBoundingClientRect()
    const next = retry.getBoundingClientRect()
    expect(aside.right).toBeLessThanOrEqual(next.left)
    expect(Math.abs(aside.top - next.top)).toBeLessThan(1)
    await userEvent.click(setWindow)
    await waitFor(() => expect(args.errorAside?.onPress).toHaveBeenCalledTimes(1))
    expect(args.onRefresh).not.toHaveBeenCalled()
    await userEvent.click(retry)
    await waitFor(() => expect(args.onRefresh).toHaveBeenCalledTimes(1))
  },
}

/** Every category disabled: historical chips still render, but ⟳ would no-op, so it is dead. */
export const NoEnabledCategories: Story = {
  args: {
    canRefresh: false,
    categories: categories.map((c) => ({ ...c, enabled: false })),
  },
}

/** A turn in flight: same spinner, but ⟳ stays (disabled) — there is no strip-owned run to cancel. */
export const LockedByTurn: Story = { args: { disabled: true } }

/** Locked by a turn with nothing to show: spinner replaces ⟳ Generate, so the chrome ⟳ returns (disabled). */
export const LockedByTurnEmpty: Story = {
  args: { disabled: true, chips: [] },
}

const RERUN_REASON = t('generationGate.chapterCloseRerun')

/** A re-run's chain holds ⟳ alone, naming it; chips write nothing, so they stay tappable. */
export const HeldByRerun: Story = {
  args: { canRefresh: false, refreshDisabledReason: RERUN_REASON },
  play: async ({ args }) => {
    // A disabled IconAction takes its reason as its accessible name.
    const refresh = screen.getByRole('button', { name: RERUN_REASON })
    expect(refresh).toHaveAttribute('aria-disabled', 'true')
    expect(refresh.closest('[title]')).toHaveAttribute('title', RERUN_REASON)
    await userEvent.click(refresh, { pointerEventsCheck: 0 })
    expect(args.onRefresh).not.toHaveBeenCalled()

    const chip = screen.getByRole('button', {
      name: t('reader:suggestions.chipLabel', { category: 'Action', text: chips[0]!.text }),
    })
    expect(chip).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(chip)
    await waitFor(() => expect(args.onTapChip).toHaveBeenCalledWith(chips[0]!.text))
  },
}

/** With no chips the body's Generate is the ⟳; it holds with the same reason. */
export const HeldByRerunEmpty: Story = {
  args: { chips: [], canRefresh: false, refreshDisabledReason: RERUN_REASON },
  play: async ({ args }) => {
    const generate = screen.getByRole('button', { name: t('reader:suggestions.generate') })
    expect(generate).toHaveAttribute('aria-disabled', 'true')
    expect(generate.closest('[title]')).toHaveAttribute('title', RERUN_REASON)
    await userEvent.click(generate, { pointerEventsCheck: 0 })
    expect(args.onRefresh).not.toHaveBeenCalled()
  },
}

const REGEN: RunState = {
  runId: 'run_regen',
  kind: CHAPTER_SUMMARY_REGEN_KIND,
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_regen',
  storyId: 'story_1',
  branchId: 'br_1',
  abortController: new AbortController(),
  currentPhase: '',
  intermediates: {},
  terminal: Promise.resolve(),
  resolveTerminal: () => {},
}
const REGEN_TX: TxState = {
  ...generationStore.getTxState(),
  runs: new Map([[REGEN.runId, REGEN]]),
}
const REGEN_REASON = t('generationGate.summaryRegen')

// What the reader's route passes while the regeneration runs, through the rules it reads.
const DURING_REGEN = {
  disabled: suggestionStripLocked(REGEN_TX, 'br_1', false),
  canRefresh: suggestionRefreshHoldReason(REGEN_TX, 'br_1') == null,
  refreshDisabledReason: suggestionRefreshHoldReason(REGEN_TX, 'br_1'),
}

// Nothing is being suggested, so nothing spins (reader-composer.md → Next-turn suggestions).
function expectNoSpinner(): void {
  expect(screen.queryByRole('progressbar')).toBeNull()
}

async function expectChipFills(onTapChip: (text: string) => void): Promise<void> {
  const chip = screen.getByRole('button', {
    name: t('reader:suggestions.chipLabel', { category: 'Action', text: chips[0]!.text }),
  })
  expect(chip).not.toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(chip, { pointerEventsCheck: 0 })
  await waitFor(() => expect(onTapChip).toHaveBeenCalledWith(chips[0]!.text))
}

async function expectHeldRefresh(name: string, onRefresh: () => void): Promise<void> {
  const refresh = screen.getByRole('button', { name })
  expect(refresh).toHaveAttribute('aria-disabled', 'true')
  expect(refresh.closest('[title]')).toHaveAttribute('title', REGEN_REASON)
  await userEvent.click(refresh, { pointerEventsCheck: 0 })
  expect(onRefresh).not.toHaveBeenCalled()
}

/** A chapter summary regeneration holds ⟳ alone, as a re-run does: live chips, no spinner. */
export const HeldBySummaryRegen: Story = {
  args: DURING_REGEN,
  play: async ({ args }) => {
    expectNoSpinner()
    await expectChipFills(args.onTapChip)
    await expectHeldRefresh(REGEN_REASON, args.onRefresh)
  },
}

/** With no chips `Generate suggestions` stays in view, disabled, where a turn shows a spinner. */
export const HeldBySummaryRegenEmpty: Story = {
  args: { ...DURING_REGEN, chips: [] },
  play: async ({ args }) => {
    expectNoSpinner()
    await expectHeldRefresh(t('reader:suggestions.generate'), args.onRefresh)
  },
}

/** A failed refresh's Retry is a refresh too; the chips that outlived the failure stay live. */
export const HeldBySummaryRegenError: Story = {
  args: { ...DURING_REGEN, phase: 'error', errorMessage: "Couldn't generate suggestions." },
  play: async ({ args }) => {
    expectNoSpinner()
    await expectChipFills(args.onTapChip)
    await expectHeldRefresh(RETRY, args.onRefresh)
  },
}

export const HeldBySummaryRegenPhone: Story = {
  args: DURING_REGEN,
  globals: { viewport: { value: 'mobile1' } },
  render: (args) => (
    <>
      <SuggestionStrip {...args} />
      <TierMark />
    </>
  ),
  play: async ({ args }) => {
    await waitForTier('phone')
    expectNoSpinner()
    await expectChipFills(args.onTapChip)
    await expectHeldRefresh(REGEN_REASON, args.onRefresh)
  },
}

export const Collapsed: Story = { args: { collapsed: true } }

/** Refresh is reachable from collapsed, so the busy signal has to survive it. */
export const CollapsedLoading: Story = { args: { collapsed: true, phase: 'loading' } }

/** Body owns the only ⟳ here — the chrome one would duplicate it. */
export const EmptyState: Story = { args: { chips: [] } }

/** Collapsed hides the body's Generate, so the chrome ⟳ comes back. */
export const EmptyStateCollapsed: Story = {
  args: { collapsed: true, chips: [] },
}

/** Deleted category: label falls back to `(removed)`, color to neutral, tap still fires. */
export const OrphanCategory: Story = {
  args: {
    chips: [
      chips[0]!,
      { categoryId: 'twist', text: 'The tally marks rearrange themselves while you watch.' },
    ],
  },
}

/** `enabled: false` gates emission, not render — this chip resolves like any other. */
export const DisabledCategory: Story = {
  args: {
    categories: categories.map((c) => (c.id === 'examine' ? { ...c, enabled: false } : c)),
    chips: [chips[2]!],
  },
}

/** Long-but-legal chips at a high count: the stack scrolls instead of pushing the composer away. */
export const OverflowingStack: Story = {
  args: {
    chips: Array.from({ length: 6 }, (_, i) => ({
      categoryId: categories[i % 3]!.id,
      text: `${'You weigh the options carefully, turning each one over before you commit to anything at all. '.repeat(3)}(${i + 1})`,
    })),
  },
}

/** Custom hex straight from the ColorPicker, plus the 3-digit shorthand it also accepts. */
export const CustomHexColor: Story = {
  args: {
    categories: [
      { id: 'twist', label: 'Twist', promptHint: '', color: '#7c3aed', enabled: true, order: 0 },
      { id: 'move', label: 'Move', promptHint: '', color: '#0aa', enabled: true, order: 1 },
    ],
    chips: [
      {
        categoryId: 'twist',
        text: 'The door was never locked — someone has been holding it shut.',
      },
      { categoryId: 'move', text: 'You back down the corridor, keeping the doorway in sight.' },
    ],
  },
}
