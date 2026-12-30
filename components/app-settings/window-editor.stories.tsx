import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { pressSheetScrim, SHEET_NO_CLOSE_MS } from '@/components/ui/sheet-scrim-probe'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { useTier } from '@/hooks/use-tier'
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { toastStore, type ToastItem } from '@/lib/toast'

import { LONGEST_FIXTURE_ID } from './model-fixtures'
import type { RowEditorHandle } from './row-editor'
import { rowWindow } from './window-chip'
import { WindowEditor, type WindowEditorProps, type WindowWriteOutcome } from './window-editor'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const MODEL = 'qwen2.5-coder:32b'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:11434/v1',
  favoriteModelIds: [],
}

function detectedProvider(modelId: string, contextWindow: number): ProviderInstance {
  return {
    ...LOCAL,
    cachedModels: [{ id: modelId, capabilities: { contextWindow }, listed: true }],
  }
}

const DETECTED = detectedProvider(MODEL, 65_536)
const OVERRIDE_OVER_DETECTED: ProviderInstance = {
  ...DETECTED,
  contextWindowOverrides: { [MODEL]: 32_768 },
}
const OVERRIDE_ONLY: ProviderInstance = {
  ...LOCAL,
  customModelIds: [MODEL],
  contextWindowOverrides: { [MODEL]: 32_768 },
}
const UNKNOWN: ProviderInstance = { ...LOCAL, customModelIds: [MODEL] }

const COPY = {
  input: t('settings:providers.models.window.inputLabel'),
  save: t('settings:providers.models.window.save'),
  resetToDetected: t('settings:providers.models.window.resetToDetected'),
  clear: t('settings:providers.models.window.clear'),
  clearDetected: t('settings:providers.models.window.clearDetected'),
  invalid: t('settings:providers.models.window.invalid'),
  writeFailed: t('settings:providers.models.window.writeFailed'),
  setWindowFailed: t('settings:immediate.failed.setWindow'),
  clearDetectedFailed: t('settings:immediate.failed.clearDetectedWindow'),
}
const title = (modelId: string = MODEL) =>
  t('settings:providers.models.window.title', { model: modelId })
const CHIP = {
  configured: t('settings:providers.models.window.chip.configured', { tokens: 32_768 }),
  detected: t('settings:providers.models.window.chip.detected', { tokens: 65_536 }),
  unknown: t('settings:providers.models.window.chip.unknown'),
}

// Long enough for a close the editor should have refused to have landed.
const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms))

const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'
const inPopover = (element: Element) =>
  element.closest('[data-radix-popper-content-wrapper]') !== null

// Plays drive the handle's close and the editor's unmount through window events: a press on a
// harness button would land outside an open Popover, which closes it before the handle can.
const CLOSE_THROUGH_HANDLE = 'story:window-editor-close'
const UNMOUNT_EDITOR = 'story:window-editor-unmount'

type CloseRecord = {
  /** Which `close()` call this is, from 1; the plays read `<call> <state>`. */
  call: number
  status: 'idle' | 'pending' | 'resolved'
  /** Whether `close()` had resolved when the task that called it ended. */
  afterOneTask: 'pending' | 'resolved' | null
  /** The editor dialog's top when `close()` resolved; null when it had left the document. */
  dialogTop: number | null
}

function dialogTop(name: string): number | null {
  const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).find((element) => {
    const labelledBy = element.getAttribute('aria-labelledby')
    return labelledBy !== null && document.getElementById(labelledBy)?.textContent === name
  })
  return dialog?.getBoundingClientRect().top ?? null
}

type HarnessProps = Omit<WindowEditorProps, 'rowWindow' | 'ref'> & {
  provider: ProviderInstance
  /** Opens the editor through its handle, with no press; again if a tier change swaps its arm. */
  openThroughHandle?: boolean
}

/** One row's chip at the row's height and right edge, as a model row places it. */
function EditorHarness({ provider, openThroughHandle = false, ...props }: HarnessProps) {
  const editor = useRef<RowEditorHandle>(null)
  const calls = useRef(0)
  const tier = useTier()
  const [mounted, setMounted] = useState(true)
  const [record, setRecord] = useState<CloseRecord>({
    call: 0,
    status: 'idle',
    afterOneTask: null,
    dialogTop: null,
  })
  const { modelId } = props
  useEffect(() => {
    if (openThroughHandle) editor.current?.open()
  }, [openThroughHandle, tier])
  useEffect(() => {
    const name = t('settings:providers.models.window.title', { model: modelId })
    const close = () => {
      const handle = editor.current
      if (handle === null) return
      calls.current += 1
      const call = calls.current
      let resolved = false
      setRecord({ call, status: 'pending', afterOneTask: null, dialogTop: null })
      void handle.close().then(() => {
        resolved = true
        const top = dialogTop(name)
        setRecord((current) =>
          current.call === call ? { ...current, status: 'resolved', dialogTop: top } : current,
        )
      })
      setTimeout(() => {
        const afterOneTask = resolved ? 'resolved' : 'pending'
        setRecord((current) => (current.call === call ? { ...current, afterOneTask } : current))
      }, 0)
    }
    const unmount = () => setMounted(false)
    window.addEventListener(CLOSE_THROUGH_HANDLE, close)
    window.addEventListener(UNMOUNT_EDITOR, unmount)
    return () => {
      window.removeEventListener(CLOSE_THROUGH_HANDLE, close)
      window.removeEventListener(UNMOUNT_EDITOR, unmount)
    }
  }, [modelId])
  // gorhom's container takes the story's height: a short one leaves the phone Sheet no room to
  // rest below canvas a scrim press can hit, or to leave past its rest.
  return (
    <View className="min-h-[480px] w-full gap-2">
      <Text testID="close-status">{`${record.call} ${record.status}`}</Text>
      <Text testID="close-after-one-task">
        {`${record.call} ${record.afterOneTask ?? 'unset'}`}
      </Text>
      <Text testID="close-dialog-top">
        {record.dialogTop === null ? 'none' : String(record.dialogTop)}
      </Text>
      <View className="min-h-touch w-full flex-row items-center justify-end">
        {mounted ? (
          <WindowEditor {...props} ref={editor} rowWindow={rowWindow(provider, modelId)} />
        ) : null}
      </View>
    </View>
  )
}

const meta: Meta<typeof EditorHarness> = {
  title: 'Compounds/AppSettings/WindowEditor',
  component: EditorHarness,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <View className="w-full gap-3">
        <TierMark />
        <Story />
      </View>
    ),
  ],
  args: {
    provider: DETECTED,
    modelId: MODEL,
    onSave: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
    onSecondary: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
    onOpenChange: fn(),
  },
}
export default meta
type Story = StoryObj<typeof EditorHarness>

async function openFromChip(chipName: string, modelId = MODEL): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: chipName }))
  const dialog = await screen.findByRole('dialog', { name: title(modelId) }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

async function expectClosed(modelId = MODEL) {
  await waitFor(
    () => expect(screen.queryByRole('dialog', { name: title(modelId) })).toBeNull(),
    WAIT,
  )
}

// gorhom's content keeps rising after it turns visible; typing into a field still moving can
// scroll the container.
async function waitForSheetSettled(dialog: HTMLElement) {
  let last = Number.NaN
  let still = 0
  await waitFor(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const top = dialog.getBoundingClientRect().top
    still = Math.abs(top - last) < 0.5 ? still + 1 : 0
    last = top
    expect(still).toBeGreaterThanOrEqual(5)
  }, WAIT)
}

/** The toasts shown from now on, as `[severity, message]`. */
function watchToasts(): { read: () => [string, string][]; stop: () => void } {
  let shown: ToastItem[] = []
  const stop = toastStore.subscribe((next) => {
    shown = next
  })
  return { read: () => shown.map((item) => [item.severity, item.message]), stop }
}

/** A write the play settles: `held.resolve(outcome)`. */
let held = Promise.withResolvers<WindowWriteOutcome>()
const holdWrites = () => {
  held = Promise.withResolvers<WindowWriteOutcome>()
  toastStore.__reset()
}

/** Save writes the typed figure and closes; the field starts empty with the detected placeholder. */
export const SavesTheTypedFigure: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByRole('button', { name: CHIP.detected })).toHaveTextContent('64k')
    const dialog = await openFromChip(CHIP.detected)
    expect(inPopover(dialog)).toBe(true)
    await expect(within(dialog).getByText('Context window · qwen2.5-coder:32b')).toBeVisible()
    await expect(within(dialog).getByText('Server reports 65,536')).toBeVisible()
    const field = within(dialog).getByLabelText(COPY.input)
    await expect(field).toHaveValue('')
    await expect(field).toHaveAttribute('placeholder', '65536')
    const save = within(dialog).getByRole('button', { name: COPY.save })
    expect(isDisabled(save)).toBe(true)

    await userEvent.type(field, '131072')
    expect(isDisabled(save)).toBe(false)
    await userEvent.click(save)

    await expectClosed()
    await expect(args.onSave).toHaveBeenCalledTimes(1)
    await expect(args.onSave).toHaveBeenCalledWith(131_072)
    await expect(args.onSecondary).not.toHaveBeenCalled()
    await expect(args.onOpenChange).toHaveBeenNthCalledWith(1, true)
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
  },
}

/** An ordinary close hands focus back to the chip: Escape, then Save. */
export const ClosingReturnsFocusToTheChip: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const chip = screen.getByRole('button', { name: CHIP.detected })
    await openFromChip(CHIP.detected)
    await userEvent.keyboard('{Escape}')
    await expectClosed()
    await waitFor(() => expect(chip).toHaveFocus(), WAIT)

    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '8192')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expectClosed()
    await waitFor(() => expect(chip).toHaveFocus(), WAIT)
  },
}

/** Enter in the field saves too, once. */
export const SavesOnEnter: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '8192{Enter}')
    await expectClosed()
    await expect(args.onSave).toHaveBeenCalledTimes(1)
    await expect(args.onSave).toHaveBeenCalledWith(8_192)
  },
}

/** An override over a detected figure: the field holds it, Save waits for a change, Reset drops it. */
export const ResetsToDetected: Story = {
  args: { provider: OVERRIDE_OVER_DETECTED },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expect(
      screen.getByRole('button', { name: 'Context window: 32,768 tokens, set by you' }),
    ).toHaveTextContent('32k')
    const dialog = await openFromChip(CHIP.configured)
    await expect(within(dialog).getByLabelText(COPY.input)).toHaveValue('32768')
    expect(isDisabled(within(dialog).getByRole('button', { name: COPY.save }))).toBe(true)
    expect(within(dialog).queryByRole('button', { name: COPY.clear })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: COPY.clearDetected })).toBeNull()

    await userEvent.click(within(dialog).getByRole('button', { name: COPY.resetToDetected }))
    await expectClosed()
    await expect(args.onSecondary).toHaveBeenCalledTimes(1)
    await expect(args.onSecondary).toHaveBeenCalledWith('reset-to-detected')
    await expect(args.onSave).not.toHaveBeenCalled()
  },
}

/** An override with nothing detected: `Clear`, and no `Server reports` line. */
export const ClearsTheOverride: Story = {
  args: { provider: OVERRIDE_ONLY },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.configured)
    expect(within(dialog).queryByText(/^Server reports/)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: COPY.resetToDetected })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await expectClosed()
    await expect(args.onSecondary).toHaveBeenCalledTimes(1)
    await expect(args.onSecondary).toHaveBeenCalledWith('clear')
  },
}

/** A detected figure alone: `Clear detected`. */
export const ClearsTheDetectedFigure: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    expect(within(dialog).queryByRole('button', { name: COPY.clear })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clearDetected }))
    await expectClosed()
    await expect(args.onSecondary).toHaveBeenCalledTimes(1)
    await expect(args.onSecondary).toHaveBeenCalledWith('clear-detected')
  },
}

/** Unknown: `ctx ?`, no placeholder, no secondary action; a typed figure saves. */
export const AnUnknownWindowOffersNoSecondary: Story = {
  args: { provider: UNKNOWN },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByRole('button', { name: 'Context window: unknown' })).toHaveTextContent(
      'ctx ?',
    )
    const dialog = await openFromChip(CHIP.unknown)
    const field = within(dialog).getByLabelText(COPY.input)
    expect(field.getAttribute('placeholder') ?? '').toBe('')
    for (const name of [COPY.resetToDetected, COPY.clear, COPY.clearDetected]) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull()
    }
    const save = within(dialog).getByRole('button', { name: COPY.save })
    expect(isDisabled(save)).toBe(true)
    await userEvent.type(field, '8192')
    await userEvent.click(save)
    await expectClosed()
    await expect(args.onSave).toHaveBeenCalledWith(8_192)
  },
}

/** A separator, a suffix or an exponent is refused with a reason, never cut short. */
export const RefusesAMalformedFigure: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    const field = within(dialog).getByLabelText(COPY.input)
    const save = within(dialog).getByRole('button', { name: COPY.save })
    for (const typed of ['32,768', '128k', '1e5', '-1', '0']) {
      await userEvent.clear(field)
      await userEvent.type(field, typed)
      expect(isDisabled(save)).toBe(true)
      await expect(within(dialog).getByText(COPY.invalid)).toBeVisible()
    }
    await expect(
      within(dialog).getByText('Enter a whole number of tokens, digits only.'),
    ).toBeVisible()

    await userEvent.clear(field)
    await userEvent.type(field, ' 32768 ')
    expect(isDisabled(save)).toBe(false)
    expect(within(dialog).queryByText(COPY.invalid)).toBeNull()
    await userEvent.click(save)
    await expect(args.onSave).toHaveBeenCalledTimes(1)
    await expect(args.onSave).toHaveBeenCalledWith(32_768)
  },
}

/** Enter writes nothing Save refuses: an unchanged, a malformed or an empty figure. */
export const EnterSavesNothingSaveRefuses: Story = {
  args: { provider: OVERRIDE_OVER_DETECTED },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.configured)
    const field = within(dialog).getByLabelText(COPY.input)
    await expect(field).toHaveValue('32768')
    await userEvent.type(field, '{Enter}')
    await expect(args.onSave).not.toHaveBeenCalled()
    for (const typed of ['32,768', '128k', '']) {
      await userEvent.clear(field)
      await userEvent.type(field, `${typed}{Enter}`)
      await expect(args.onSave).not.toHaveBeenCalled()
    }
    await settle()
    await expect(args.onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
  },
}

/** A failed Save keeps the editor and the typed figure, with the error; the next open starts over. */
export const AFailedSaveKeepsItOpen: Story = {
  args: { onSave: fn(async (): Promise<WindowWriteOutcome> => 'failed') },
  beforeEach: () => toastStore.__reset(),
  play: async ({ args }) => {
    const toasts = watchToasts()
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    const field = within(dialog).getByLabelText(COPY.input)
    await userEvent.type(field, '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))

    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(field).toHaveValue('4096')
    await expect(field).toHaveFocus()
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
    await expect(args.onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toasts.read()).toEqual([])
    toasts.stop()

    await userEvent.keyboard('{Escape}')
    await expectClosed()
    const reopened = await openFromChip(CHIP.detected)
    await expect(within(reopened).getByLabelText(COPY.input)).toHaveValue('')
    expect(within(reopened).queryByText(COPY.writeFailed)).toBeNull()
  },
}

/** After a failed Save, Save writes again, and its success closes the editor. */
export const AFailedSaveCanBeSavedAgain: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
    const save = within(dialog).getByRole('button', { name: COPY.save })
    await userEvent.click(save)
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(1), WAIT)
    held.resolve('failed')
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()

    held = Promise.withResolvers<WindowWriteOutcome>()
    await userEvent.click(save)
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(2), WAIT)
    await expect(args.onSave).toHaveBeenLastCalledWith(4_096)
    held.resolve('ok')
    await expectClosed()
  },
}

/** A writer that rejects is a failed write: the editor stays open with the error. */
export const ARejectingWriterKeepsItOpen: Story = {
  args: {
    onSave: fn(async (): Promise<WindowWriteOutcome> => {
      throw new Error('disk full')
    }),
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(args.onSave).toHaveBeenCalledWith(4_096)
    expect(isDisabled(within(dialog).getByRole('button', { name: COPY.save }))).toBe(false)
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
  },
}

/** A failed secondary action keeps the editor open with the same error. */
export const AFailedClearKeepsItOpen: Story = {
  args: {
    provider: OVERRIDE_ONLY,
    onSecondary: fn(async (): Promise<WindowWriteOutcome> => 'failed'),
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.configured)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(args.onSecondary).toHaveBeenCalledWith('clear')
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
    await expect(within(dialog).getByLabelText(COPY.input)).toHaveFocus()
  },
}

/** A stale store means the write landed (C2): the editor closes as it does on `ok`. */
export const AStaleStoreClosesItAsSaved: Story = {
  args: { onSave: fn(async (): Promise<WindowWriteOutcome> => 'stale') },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expectClosed()
    await expect(args.onSave).toHaveBeenCalledWith(4_096)
    expect(screen.queryByText(COPY.writeFailed)).toBeNull()
  },
}

/** The three chip states: the label, the accessible name, and the mark on the user's figure. */
export const ChipStates: Story = {
  render: (args) => (
    <View className="w-full gap-2">
      <EditorHarness {...args} provider={OVERRIDE_OVER_DETECTED} />
      <EditorHarness {...args} provider={DETECTED} />
      <EditorHarness {...args} provider={UNKNOWN} />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const configured = screen.getByRole('button', { name: CHIP.configured })
    const detected = screen.getByRole('button', { name: CHIP.detected })
    const unknown = screen.getByRole('button', { name: CHIP.unknown })
    await expect(configured).toHaveTextContent('32k')
    await expect(detected).toHaveTextContent('64k')
    await expect(unknown).toHaveTextContent('ctx ?')
    expect(within(configured).queryByTestId('window-chip-mark')).not.toBeNull()
    expect(within(detected).queryByTestId('window-chip-mark')).toBeNull()
    expect(within(unknown).queryByTestId('window-chip-mark')).toBeNull()
    await expect(unknown).toHaveClass('border-dashed')
    await expect(detected).not.toHaveClass('border-dashed')
  },
}

/** The handle opens the Popover with no press, as a landing does. */
export const OpensThroughTheHandle: Story = {
  args: { openThroughHandle: true },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await screen.findByRole('dialog', { name: title() }, WAIT)
    await waitFor(() => expect(dialog).toBeVisible(), WAIT)
    expect(inPopover(dialog)).toBe(true)
    await expect(args.onOpenChange).toHaveBeenCalledWith(true)
  },
}

/** Phone: the chip opens a bottom Sheet, which saves and closes the same way. */
export const PhoneOpensASheet: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    expect(inPopover(dialog)).toBe(false)
    await waitForSheetSettled(dialog)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '16384')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))

    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(16_384), WAIT)
    await waitFor(() => expect(args.onOpenChange).toHaveBeenLastCalledWith(false), WAIT)
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: CHIP.detected })).toHaveAttribute(
          'aria-expanded',
          'false',
        ),
      WAIT,
    )
  },
}

/** Phone: Enter right behind a key, before the Sheet's portal has handed the key's text on. */
export const PhoneEnterSavesTheLastKey: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    const field = within(dialog).getByLabelText<HTMLInputElement>(COPY.input)
    await userEvent.type(field, '13107')
    await settle()

    // By hand: user-event waits a task after a key, and the portal is done by then.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '131072')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await Promise.resolve()
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )

    await waitFor(() => expect(args.onSave).toHaveBeenCalled(), WAIT)
    await settle()
    expect(args.onSave).toHaveBeenCalledTimes(1)
    expect(args.onSave).toHaveBeenCalledWith(131_072)
  },
}

/** Phone: the handle opens the Sheet with no press. */
export const PhoneOpensThroughTheHandle: Story = {
  globals: PHONE,
  args: { openThroughHandle: true },
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await screen.findByRole('dialog', { name: title() }, WAIT)
    await waitFor(() => expect(dialog).toBeVisible(), WAIT)
    expect(inPopover(dialog)).toBe(false)
    await expect(args.onOpenChange).toHaveBeenCalledWith(true)
  },
}

/** The longest fixture id wraps in the title, and the Popover stays inside the window. */
export const ALongModelIdWraps: Story = {
  args: {
    modelId: LONGEST_FIXTURE_ID,
    provider: detectedProvider(LONGEST_FIXTURE_ID, 131_072),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const chipName = t('settings:providers.models.window.chip.detected', { tokens: 131_072 })
    const dialog = await openFromChip(chipName, LONGEST_FIXTURE_ID)
    const heading = within(dialog).getByText(title(LONGEST_FIXTURE_ID))
    await expect(heading).toBeVisible()
    expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth)
    expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
  },
}

const closeStatus = () => screen.getByTestId('close-status')
const closeAfterOneTask = () => screen.getByTestId('close-after-one-task')

function closeThroughHandle() {
  window.dispatchEvent(new Event(CLOSE_THROUGH_HANDLE))
}

async function withWindowWidth(width: number, play: () => Promise<void>) {
  const browser = await import('vitest/browser').catch(() => null)
  if (browser == null) return
  const original = { width: window.innerWidth, height: window.innerHeight }
  await browser.page.viewport(width, original.height)
  try {
    await play()
  } finally {
    await browser.page.viewport(original.width, original.height)
  }
}

/** Desktop: the handle's `close()` closes the Popover and resolves within the task that called it. */
export const DesktopCloseResolvesAtOnce: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await openFromChip(CHIP.detected)
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 resolved'), WAIT)
    await expect(closeStatus()).toHaveTextContent('1 resolved')
    await expectClosed()
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)

    // Already closed: at once too.
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('2 resolved'), WAIT)
  },
}

/** Phone: `close()` stays pending a task later; resolves once the Sheet has left its rest. */
export const PhoneCloseWaitsForTheSheetsExit: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    const rested = dialog.getBoundingClientRect()

    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 pending'), WAIT)
    await waitFor(() => expect(closeStatus()).toHaveTextContent('1 resolved'), WAIT)
    // Resolved after the exit: the Sheet sat at or below where its bottom rested, or had gone.
    const top = screen.getByTestId('close-dialog-top').textContent
    if (top !== 'none') expect(Number(top)).toBeGreaterThanOrEqual(rested.bottom - 1)
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)

    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('2 resolved'), WAIT)
  },
}

/** Phone: an editor unmounted while its close waits settles the close; the Sheet reports no exit. */
export const PhoneCloseResolvesWhenTheEditorUnmounts: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    closeThroughHandle()
    window.dispatchEvent(new Event(UNMOUNT_EDITOR))
    await waitFor(() => expect(closeStatus()).toHaveTextContent('1 resolved'), WAIT)
    expect(screen.queryByRole('button', { name: CHIP.detected })).toBeNull()
  },
}

/**
 * Phone: a tier change mid-exit swaps in the Popover arm (no `onDismissed`); close still resolves.
 * The resize must land inside the 0.7 s exit, else `onDismissed` resolves it, skipping the cut.
 */
export const PhoneCloseResolvesWhenATierChangeCutsTheExitShort: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    closeThroughHandle()
    await withWindowWidth(1200, async () => {
      await waitForTier('desktop', WAIT)
      await waitFor(() => expect(closeStatus()).toHaveTextContent('1 resolved'), WAIT)
    })
  },
}

/** Phone: a second `close()` during the first Sheet exit waits too; the Sheet is still presented. */
export const PhoneASecondCloseWaitsForTheSameExit: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 pending'), WAIT)
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('2 pending'), WAIT)
    await waitFor(() => expect(closeStatus()).toHaveTextContent('2 resolved'), WAIT)
  },
}

/** Phone: a scrim press starts the exit; a `close()` sent at once still waits for it. */
export const PhoneCloseWaitsForAnExitAlreadyUnderWay: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    await pressSheetScrim(screen.getByTestId('close-status'))
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 pending'), WAIT)
    await waitFor(() => expect(closeStatus()).toHaveTextContent('1 resolved'), WAIT)
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
  },
}

/** First `close()` resolved with the Sheet gone (below its risen bottom, or out), none after. */
async function expectCloseResolvedWithNoSheetLeft() {
  let restBottom = Number.POSITIVE_INFINITY
  let watching = true
  const watch = () => {
    const bottom = screen.queryByRole('dialog', { name: title() })?.getBoundingClientRect().bottom
    if (bottom !== undefined) restBottom = Math.min(restBottom, bottom)
    if (watching) requestAnimationFrame(watch)
  }
  watch()
  try {
    await waitFor(() => expect(closeStatus()).toHaveTextContent('1 resolved'), WAIT)
  } finally {
    watching = false
  }
  const top = screen.getByTestId('close-dialog-top').textContent
  if (top !== 'none') expect(Number(top)).toBeGreaterThanOrEqual(restBottom - 1)
  // Well past gorhom's mount, so a Sheet still to rise would be in the document.
  await settle(500)
  expect(screen.queryByRole('dialog', { name: title() })).toBeNull()
}

/** Phone: a `close()` as the press returns, before the Sheet shows, waits for it to rise and go. */
export const PhoneCloseRightAfterThePressWaitsForTheSheet: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    await userEvent.click(screen.getByRole('button', { name: CHIP.detected }))
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 pending'), WAIT)
    await expectCloseResolvedWithNoSheetLeft()
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
  },
}

/**
 * Phone: a `close()` in the press's task, before sheet.tsx presents, waits likewise: the editor
 * can't see if the present went out, so the Sheet rises, then leaves.
 */
export const PhoneCloseBeforeThePresentWaitsForTheSheet: Story = {
  globals: PHONE,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    screen.getByRole('button', { name: CHIP.detected }).click()
    await Promise.resolve()
    closeThroughHandle()
    await waitFor(() => expect(closeAfterOneTask()).toHaveTextContent('1 pending'), WAIT)
    await expectCloseResolvedWithNoSheetLeft()
    await expect(args.onOpenChange).toHaveBeenNthCalledWith(1, true)
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
  },
}

/** overlays.md: a pending save holds the Popover against an outside click and Escape. */
export const AHeldSaveRefusesAnOutsideClose: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)

    await userEvent.click(closeStatus())
    await userEvent.keyboard('{Escape}')
    await settle()
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
    await expect(args.onOpenChange).not.toHaveBeenCalledWith(false)

    held.resolve('ok')
    await expectClosed()
  },
}

/** Phone: a pending save holds the Sheet against a scrim press. */
export const PhoneAHeldSaveRefusesTheScrim: Story = {
  globals: PHONE,
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    await waitForSheetSettled(dialog)
    await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)

    await pressSheetScrim(closeStatus())
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
    await expect(args.onOpenChange).not.toHaveBeenCalledWith(false)

    held.resolve('ok')
    await waitFor(() => expect(args.onOpenChange).toHaveBeenLastCalledWith(false), WAIT)
  },
}

/** A Save that fails after the editor closed has no inline line to show, so it toasts. */
export const ASaveFailingAfterTheEditorClosedToasts: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    const toasts = watchToasts()
    try {
      await waitForTier('desktop', WAIT)
      const dialog = await openFromChip(CHIP.detected)
      await userEvent.type(within(dialog).getByLabelText(COPY.input), '4096')
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
      await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)
      closeThroughHandle()
      await expectClosed()

      held.resolve('failed')
      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.setWindowFailed]]), WAIT)
    } finally {
      toasts.stop()
    }
  },
}

/** `Clear detected` failing after the close toasts its own copy. */
export const AClearDetectedFailingAfterTheEditorClosedToasts: Story = {
  args: { onSecondary: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    const toasts = watchToasts()
    try {
      await waitForTier('desktop', WAIT)
      const dialog = await openFromChip(CHIP.detected)
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.clearDetected }))
      await waitFor(() => expect(args.onSecondary).toHaveBeenCalledWith('clear-detected'), WAIT)
      closeThroughHandle()
      await expectClosed()

      held.resolve('failed')
      await waitFor(
        () => expect(toasts.read()).toEqual([['error', COPY.clearDetectedFailed]]),
        WAIT,
      )
    } finally {
      toasts.stop()
    }
  },
}

/** A write that lands after the editor closed and reopened leaves the new session open. */
export const ASaveLandingAfterAReopenLeavesTheNewEditorOpen: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const first = await openFromChip(CHIP.detected)
    await userEvent.type(within(first).getByLabelText(COPY.input), '4096')
    await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)
    closeThroughHandle()
    await expectClosed()
    const reopened = await openFromChip(CHIP.detected)

    held.resolve('ok')
    await settle()

    expect(screen.getByRole('dialog', { name: title() })).toBe(reopened)
    await expect(args.onOpenChange).toHaveBeenLastCalledWith(true)
  },
}

/** Its failure toasts, as one after a close does, and shows no line in the new session. */
export const ASaveFailingAfterAReopenToasts: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    const toasts = watchToasts()
    try {
      await waitForTier('desktop', WAIT)
      const first = await openFromChip(CHIP.detected)
      await userEvent.type(within(first).getByLabelText(COPY.input), '4096')
      await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
      await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)
      closeThroughHandle()
      await expectClosed()
      const reopened = await openFromChip(CHIP.detected)

      held.resolve('failed')

      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.setWindowFailed]]), WAIT)
      expect(within(reopened).queryByText(COPY.writeFailed)).toBeNull()
    } finally {
      toasts.stop()
    }
  },
}

/** A figure typed while Save runs is not what the write stored: the editor stays open on it. */
export const AnEditDuringAHeldSaveKeepsTheEditorOpen: Story = {
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openFromChip(CHIP.detected)
    const field = within(dialog).getByLabelText(COPY.input)
    await userEvent.type(field, '4096')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith(4_096), WAIT)
    await userEvent.type(field, '8')

    held.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: title() })).toBe(dialog)
    await expect(field).toHaveValue('40968')
  },
}

/** The editor over a provider that each landed write changes, as the store's re-read does. */
function StoringHarness({ provider: initial, onSave, ...props }: HarnessProps) {
  const [provider, setProvider] = useState(initial)
  const save = async (tokens: number): Promise<WindowWriteOutcome> => {
    const outcome = await onSave(tokens)
    if (outcome !== 'failed') {
      setProvider((current) => ({
        ...current,
        contextWindowOverrides: { ...current.contextWindowOverrides, [props.modelId]: tokens },
      }))
    }
    return outcome
  }
  return <EditorHarness {...props} provider={provider} onSave={save} />
}

/** Saves `4096`, closes the editor while the write is held, then reopens it. */
async function reopenOverAHeldSave(onSave: WindowEditorProps['onSave']): Promise<HTMLElement> {
  const first = await openFromChip(CHIP.detected)
  await userEvent.type(within(first).getByLabelText(COPY.input), '4096')
  await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(4_096), WAIT)
  closeThroughHandle()
  await expectClosed()
  const reopened = await openFromChip(CHIP.detected)
  await expect(within(reopened).getByLabelText(COPY.input)).toHaveValue('')
  return reopened
}

const SET_4096 = t('settings:providers.models.window.chip.configured', { tokens: 4_096 })

/** Reopened untouched before the held Save lands, the field follows the figure the write stored. */
export const AnUntouchedReopenFollowsAWriteLandingUnderIt: Story = {
  render: (args) => <StoringHarness {...args} />,
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const reopened = await reopenOverAHeldSave(args.onSave)

    held.resolve('ok')
    await screen.findByRole('button', { name: SET_4096 }, WAIT)
    await waitFor(
      () => expect(within(reopened).getByLabelText(COPY.input)).toHaveValue('4096'),
      WAIT,
    )
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(true)
    await expect(within(reopened).getByRole('button', { name: COPY.resetToDetected })).toBeVisible()
  },
}

/** Reopened and edited before the held Save lands, the field keeps the user's figure. */
export const AnEditedReopenKeepsItsEditWhenAWriteLandsUnderIt: Story = {
  render: (args) => <StoringHarness {...args} />,
  args: { onSave: fn(() => held.promise) },
  beforeEach: holdWrites,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const reopened = await reopenOverAHeldSave(args.onSave)
    await userEvent.type(within(reopened).getByLabelText(COPY.input), '2048')

    held.resolve('ok')
    await screen.findByRole('button', { name: SET_4096 }, WAIT)
    await settle()
    await expect(within(reopened).getByLabelText(COPY.input)).toHaveValue('2048')
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(false)
  },
}
