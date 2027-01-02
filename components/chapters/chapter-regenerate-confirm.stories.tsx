import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { externalCell } from '@/components/story-settings/external-cell'
import { t } from '@/lib/i18n'

import {
  ChapterRegenerateConfirm,
  type ChapterRegenerateConfirmProps,
} from './chapter-regenerate-confirm'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const BLOCKED_REASON = t('generationGate.inFlight')

const COPY = {
  title: "Regenerate chapter 2's summary?",
  framing:
    'gemma-4-26b reads chapter 2 again (12,140 tok) and writes a new title, summary, theme and keywords. They replace the current ones, your edits included.',
  framingNoModel:
    'The AI reads chapter 2 again (12,140 tok) and writes a new title, summary, theme and keywords. They replace the current ones, your edits included.',
  worldAndUndo:
    "Lore and world state aren't changed. You can undo this from the reader's menu, or with Cmd/Ctrl-Z.",
  cancel: 'Cancel',
  regenerate: 'Regenerate',
}

function findDialog() {
  return screen.findByRole('alertdialog', { name: COPY.title }, WAIT)
}

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name })
}

const meta: Meta<typeof ChapterRegenerateConfirm> = {
  title: 'Compounds/Chapters/ChapterRegenerateConfirm',
  component: ChapterRegenerateConfirm,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  args: {
    open: true,
    chapterNumber: 2,
    model: 'gemma-4-26b',
    tokens: 12_140,
    onCancel: fn(),
    onConfirm: fn(),
  },
}

export default meta
type Story = StoryObj<typeof meta>

/** chapter-timeline.md → Regenerate summary's sketch: the two paragraphs, then the two buttons. */
export const NamesModelAndSize: Story = {
  play: async () => {
    const dialog = await findDialog()
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.framing))
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.worldAndUndo))
    const describedBy = dialog.getAttribute('aria-describedby')
    const text = document.getElementById(describedBy ?? '')?.textContent ?? ''
    expect(text.indexOf(COPY.framing)).toBeLessThan(text.indexOf(COPY.worldAndUndo))

    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.map((each) => each.textContent)).toEqual([COPY.cancel, COPY.regenerate])
    for (const each of buttons) expect(each).not.toHaveAttribute('aria-disabled', 'true')
  },
}

/** `lore-mgmt` resolves to no model: the framing names none, and the press still confirms. */
export const NoModel: Story = {
  args: { model: null },
  play: async ({ args }) => {
    const dialog = await findDialog()
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.framingNoModel))
    await userEvent.click(button(COPY.regenerate))
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalledTimes(1), WAIT)
  },
}

export const RegenerateConfirms: Story = {
  play: async ({ args }) => {
    await findDialog()
    await userEvent.click(button(COPY.regenerate))
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalledTimes(1), WAIT)
    // It doesn't ask to close: the owner closes it on the press.
    expect(args.onCancel).not.toHaveBeenCalled()
  },
}

export const CancelCancels: Story = {
  play: async ({ args }) => {
    await findDialog()
    await userEvent.click(button(COPY.cancel))
    await waitFor(() => expect(args.onCancel).toHaveBeenCalledTimes(1), WAIT)
    expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

/** alert-dialog.md → Copy contract: Esc is Cancel. */
export const EscapeCancels: Story = {
  play: async ({ args }) => {
    await findDialog()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(args.onCancel).toHaveBeenCalledTimes(1), WAIT)
    expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

/** A run holds the gate: `Regenerate` disables with its reason; Cancel stays live. */
export const Blocked: Story = {
  args: { blockedReason: BLOCKED_REASON },
  play: async ({ args }) => {
    await findDialog()
    const regenerate = button(COPY.regenerate)
    // Past user-event's pointer-events check, so only the disabled wiring stops the press.
    await userEvent.click(regenerate, { pointerEventsCheck: 0 })
    expect(args.onConfirm).not.toHaveBeenCalled()
    expect(regenerate).toHaveAttribute('aria-disabled', 'true')
    expect(regenerate.closest('[title]')).toHaveAttribute('title', BLOCKED_REASON)
    await userEvent.click(button(COPY.cancel))
    await waitFor(() => expect(args.onCancel).toHaveBeenCalledTimes(1), WAIT)
  },
}

const gate = externalCell<string | undefined>(undefined)

/** The route's gate, which a run can close while the confirm is up. */
function GatedConfirm(props: ChapterRegenerateConfirmProps) {
  const blockedReason = useSyncExternalStore(gate.subscribe, gate.get)
  return <ChapterRegenerateConfirm {...props} blockedReason={blockedReason} />
}

/** The focused action disabling drops focus to the page; the dialog takes it back. */
export const FocusStaysWhenARunStarts: Story = {
  beforeEach: () => {
    gate.set(undefined)
  },
  render: (args) => <GatedConfirm {...args} />,
  play: async ({ args }) => {
    const dialog = await findDialog()
    const regenerate = button(COPY.regenerate)
    regenerate.focus()
    await expect(regenerate).toHaveFocus()

    gate.set(BLOCKED_REASON)
    await waitFor(() => expect(regenerate).toHaveAttribute('aria-disabled', 'true'), WAIT)
    await waitFor(() => expect(regenerate).not.toHaveFocus(), WAIT)
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true), WAIT)
    await userEvent.keyboard('{Enter}')
    expect(args.onConfirm).not.toHaveBeenCalled()
  },
}
