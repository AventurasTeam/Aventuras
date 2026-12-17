import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'
import { toastStore, type ToastItem } from '@/lib/toast'

import { InputWindowEditor, type InputWindowEditorProps } from './input-window-editor'
import type { WindowWriteOutcome } from './window-editor'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const MODEL = 'nomic-embed-text'

const COPY = {
  title: t('settings:providers.inputWindow.title', { model: MODEL }),
  label: t('settings:providers.inputWindow.label'),
  save: t('settings:providers.inputWindow.save'),
  clear: t('settings:providers.inputWindow.clear'),
  invalid: t('settings:providers.inputWindow.invalid'),
  writeFailed: t('settings:providers.inputWindow.writeFailed'),
  setFailed: t('settings:immediate.failed.setInputWindow'),
}
// The embedder's assumed window, in every spelling the chip or editor could show it.
const ASSUMED = /8,?192|8k/i

const meta: Meta<typeof InputWindowEditor> = {
  title: 'Compounds/AppSettings/InputWindowEditor',
  component: InputWindowEditor,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      // Room below the row for the Popover to open in.
      <View className="min-h-[480px] w-full gap-3">
        <TierMark />
        <View className="min-h-touch w-full flex-row items-center justify-end">
          <Story />
        </View>
      </View>
    ),
  ],
  args: {
    modelId: MODEL,
    maxInputTokens: undefined,
    onWrite: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
  },
}
export default meta
type Story = StoryObj<typeof InputWindowEditor>

/** A promise the play settles itself; `beforeEach` makes a fresh one per story. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

let heldWrite = deferred<WindowWriteOutcome>()

/** The toasts shown from now on, as `[severity, message]`. */
function watchToasts(): { read: () => [string, string][]; stop: () => void } {
  toastStore.__reset()
  let shown: ToastItem[] = []
  const stop = toastStore.subscribe((next) => {
    shown = next
  })
  return { read: () => shown.map((item) => [item.severity, item.message]), stop }
}

const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'

async function openEditor(): Promise<HTMLElement> {
  await userEvent.click(screen.getByTestId('model-input-window-chip'))
  const dialog = await screen.findByRole('dialog', { name: COPY.title }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

async function expectClosed() {
  await waitFor(() => expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull(), WAIT)
}

/** Unset: the dashed unknown chip, and no figure in it, its name, or the editor. */
export const UnsetShowsNoFigure: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const chip = screen.getByTestId('model-input-window-chip')
    await expect(chip).toHaveAttribute('aria-label', 'Input window: unknown')
    await expect(chip).toHaveTextContent('in ?')
    await expect(chip).not.toHaveTextContent(ASSUMED)
    expect(chip.getAttribute('aria-label')).not.toMatch(ASSUMED)
    await expect(chip).toHaveClass('border-dashed')
    expect(within(chip).queryByTestId('input-window-chip-mark')).toBeNull()

    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await expect(field).toHaveValue('')
    expect(field.getAttribute('placeholder') ?? '').not.toMatch(ASSUMED)
    await expect(dialog).not.toHaveTextContent(ASSUMED)
    expect(within(dialog).queryByRole('button', { name: COPY.clear })).toBeNull()
  },
}

/** Set: the user's figure, filled and marked. */
export const SetReadsAsSetByYou: Story = {
  args: { maxInputTokens: 512 },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const chip = screen.getByTestId('model-input-window-chip')
    await expect(chip).toHaveAttribute('aria-label', 'Input window: 512 tokens, set by you')
    await expect(chip).toHaveTextContent('512')
    await expect(chip).not.toHaveClass('border-dashed')
    await expect(within(chip).getByTestId('input-window-chip-mark')).toBeInTheDocument()
  },
}

/** A typed figure saves and closes. */
export const SavesTheTypedFigure: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const save = within(dialog).getByRole('button', { name: COPY.save })
    expect(isDisabled(save)).toBe(true)
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '512')
    expect(isDisabled(save)).toBe(false)
    await userEvent.click(save)
    await expectClosed()
    await expect(args.onWrite).toHaveBeenCalledTimes(1)
    await expect(args.onWrite).toHaveBeenCalledWith(512)
  },
}

/** A set figure: the field holds it, Save waits for a change, Clear removes it. */
export const ClearRemovesTheFigure: Story = {
  args: { maxInputTokens: 512 },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await expect(within(dialog).getByLabelText(COPY.label)).toHaveValue('512')
    expect(isDisabled(within(dialog).getByRole('button', { name: COPY.save }))).toBe(true)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await expectClosed()
    await expect(args.onWrite).toHaveBeenCalledTimes(1)
    await expect(args.onWrite).toHaveBeenCalledWith(null)
  },
}

/** A fraction is no window: the error shows, Save stays off and Enter writes nothing. */
export const RefusesAFraction: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    // Enter runs the same guard as Save: a refused figure writes nothing.
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '1.5{Enter}')
    await expect(within(dialog).getByText(COPY.invalid)).toBeVisible()
    expect(isDisabled(within(dialog).getByRole('button', { name: COPY.save }))).toBe(true)
    await expect(args.onWrite).not.toHaveBeenCalled()
  },
}

/** A failed write keeps the editor open with its error. */
export const FailedWriteStaysOpen: Story = {
  args: { onWrite: fn(async (): Promise<WindowWriteOutcome> => 'failed') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '2048')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(dialog).toBeVisible()
  },
}

/** Chromium blurs a button as it disables; the field must hold focus while Save runs. */
export const FocusStaysInTheEditorWhileSaving: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await userEvent.type(field, '512')
    const save = within(dialog).getByRole('button', { name: COPY.save })
    save.focus()
    await expect(save).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await waitFor(() => expect(isDisabled(save)).toBe(true), WAIT)
    await expect(field).toHaveFocus()

    heldWrite.resolve('ok')
    await expectClosed()
  },
}

/** A write that fails after the editor closed has no inline line left to show, so it toasts. */
export const AWriteFailingAfterTheEditorClosedToasts: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    try {
      const dialog = await openEditor()
      await userEvent.type(within(dialog).getByLabelText(COPY.label), '2048')
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
      await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
      // A held editor still closes on a press of its trigger.
      await userEvent.click(screen.getByTestId('model-input-window-chip'))
      await expectClosed()

      heldWrite.resolve('failed')
      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.setFailed]]), WAIT)
    } finally {
      toasts.stop()
    }
  },
}

const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms))

/** overlays.md: a pending save holds the Popover against an outside press and Escape. */
export const AHeldSaveRefusesAnOutsideClose: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(4_096), WAIT)

    await userEvent.click(document.body)
    await userEvent.keyboard('{Escape}')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)

    heldWrite.resolve('ok')
    await expectClosed()
  },
}

/** A stale store means the write landed (C2): the editor closes as it does on `ok`. */
export const AStaleStoreClosesItAsSaved: Story = {
  args: { onWrite: fn(async (): Promise<WindowWriteOutcome> => 'stale') },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '512')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expectClosed()
    await expect(args.onWrite).toHaveBeenCalledWith(512)
  },
}

/** Clear and Save are one write at a time: Clear is off while a Save runs. */
export const ClearIsOffWhileASaveRuns: Story = {
  args: { maxInputTokens: 512, onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await userEvent.clear(field)
    await userEvent.type(field, '1024')
    const clear = within(dialog).getByRole('button', { name: COPY.clear })
    expect(isDisabled(clear)).toBe(false)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(1_024), WAIT)
    await waitFor(() => expect(isDisabled(clear)).toBe(true), WAIT)

    heldWrite.resolve('ok')
    await expectClosed()
  },
}

/** A writer that rejects is a failed write: the editor stays open with the error. */
export const ARejectingWriterKeepsItOpen: Story = {
  args: {
    onWrite: fn(async (): Promise<WindowWriteOutcome> => {
      throw new Error('disk full')
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.type(within(dialog).getByLabelText(COPY.label), '512')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(dialog).toBeVisible()
  },
}

/** A write that lands after the editor closed and reopened leaves the new session open. */
export const AWriteLandingAfterAReopenLeavesTheNewEditorOpen: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const first = await openEditor()
    await userEvent.type(within(first).getByLabelText(COPY.label), '4096')
    await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(4_096), WAIT)
    // A held editor still closes on a press of its trigger.
    await userEvent.click(screen.getByTestId('model-input-window-chip'))
    await expectClosed()
    const reopened = await openEditor()

    heldWrite.resolve('ok')
    await settle()

    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(reopened)
  },
}

/** Its failure toasts, as one after a close does, and shows no line in the new session. */
export const AWriteFailingAfterAReopenToasts: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    try {
      const first = await openEditor()
      await userEvent.type(within(first).getByLabelText(COPY.label), '4096')
      await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
      await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(4_096), WAIT)
      await userEvent.click(screen.getByTestId('model-input-window-chip'))
      await expectClosed()
      const reopened = await openEditor()

      heldWrite.resolve('failed')

      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.setFailed]]), WAIT)
      expect(within(reopened).queryByText(COPY.writeFailed)).toBeNull()
    } finally {
      toasts.stop()
    }
  },
}

/** An edit typed while Save runs is not what the write stored: the editor stays open on it. */
export const AnEditDuringAHeldSaveKeepsTheEditorOpen: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await userEvent.type(field, '512')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(512), WAIT)
    await userEvent.type(field, '4')

    heldWrite.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
    await expect(field).toHaveValue('5124')
  },
}

/** The same holds when the held write is a Clear. */
export const AnEditDuringAHeldClearKeepsTheEditorOpen: Story = {
  args: { maxInputTokens: 512, onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(null), WAIT)
    await userEvent.type(field, '1')

    heldWrite.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
    await expect(field).toHaveValue('5121')
  },
}

/** A stale outcome means the write landed: an edit made meanwhile still keeps the editor open. */
export const AnEditDuringAHeldSaveKeepsTheEditorOpenOnStale: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.label)
    await userEvent.type(field, '512')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledWith(512), WAIT)
    await userEvent.type(field, '4')

    heldWrite.resolve('stale')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
  },
}

// ── A write landing after a reopen ─────────────────────────────────────────

/** The editor over a stored figure that each landed write changes, as the store's re-read does. */
function StoringHarness({ maxInputTokens: initial, onWrite, ...props }: InputWindowEditorProps) {
  const [maxInputTokens, setMaxInputTokens] = useState(initial)
  const write = async (tokens: number | null): Promise<WindowWriteOutcome> => {
    const outcome = await onWrite(tokens)
    if (outcome !== 'failed') setMaxInputTokens(tokens ?? undefined)
    return outcome
  }
  return <InputWindowEditor {...props} maxInputTokens={maxInputTokens} onWrite={write} />
}

/** Saves `4096` and closes the editor on the chip while the write is held, then reopens it. */
async function reopenOverAHeldSave(
  onWrite: InputWindowEditorProps['onWrite'],
): Promise<HTMLElement> {
  const first = await openEditor()
  await userEvent.type(within(first).getByLabelText(COPY.label), '4096')
  await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
  await waitFor(() => expect(onWrite).toHaveBeenCalledWith(4_096), WAIT)
  await userEvent.click(screen.getByTestId('model-input-window-chip'))
  await expectClosed()
  const reopened = await openEditor()
  await expect(within(reopened).getByLabelText(COPY.label)).toHaveValue('')
  return reopened
}

/** Reopened untouched before the held Save lands, the field follows the figure the write stored. */
export const AnUntouchedReopenFollowsAWriteLandingUnderIt: Story = {
  render: (args) => <StoringHarness {...args} />,
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const reopened = await reopenOverAHeldSave(args.onWrite)

    heldWrite.resolve('ok')
    await waitFor(
      () =>
        expect(screen.getByTestId('model-input-window-chip')).toHaveAttribute(
          'aria-label',
          'Input window: 4,096 tokens, set by you',
        ),
      WAIT,
    )
    await waitFor(
      () => expect(within(reopened).getByLabelText(COPY.label)).toHaveValue('4096'),
      WAIT,
    )
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(true)
    await expect(within(reopened).getByRole('button', { name: COPY.clear })).toBeVisible()
  },
}

/** Reopened and edited before the held Save lands, the field keeps the user's figure. */
export const AnEditedReopenKeepsItsEditWhenAWriteLandsUnderIt: Story = {
  render: (args) => <StoringHarness {...args} />,
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const reopened = await reopenOverAHeldSave(args.onWrite)
    await userEvent.type(within(reopened).getByLabelText(COPY.label), '2048')

    heldWrite.resolve('ok')
    await waitFor(
      () =>
        expect(screen.getByTestId('model-input-window-chip')).toHaveAttribute(
          'aria-label',
          'Input window: 4,096 tokens, set by you',
        ),
      WAIT,
    )
    await settle()
    await expect(within(reopened).getByLabelText(COPY.label)).toHaveValue('2048')
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(false)
  },
}
