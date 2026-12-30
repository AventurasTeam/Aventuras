import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { AppSettingsStaleStoreError, type ProviderEmbeddingDimResult } from '@/lib/actions'
import type { CapabilityOverride, ProviderCapabilities } from '@/lib/db'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import type { MatryoshkaOverrideWrite } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { toastStore, type ToastItem } from '@/lib/toast'

import { MatryoshkaEditor, type MatryoshkaEditorProps } from './matryoshka-editor'
import type { WindowWriteOutcome } from './window-editor'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const MODEL = 'nomic-embed-text'

const COPY = {
  title: t('settings:providers.matryoshka.title', { model: MODEL }),
  probeNow: t('settings:providers.matryoshka.probeNow'),
  enable: t('settings:providers.matryoshka.enable'),
  dims: t('settings:providers.matryoshka.dimsLabel'),
  save: t('settings:providers.matryoshka.save'),
  resetToDetected: t('settings:providers.matryoshka.resetToDetected'),
  clear: t('settings:providers.matryoshka.clear'),
  unprobedHint: t('settings:providers.matryoshka.unprobedHint'),
  saveFirst: t('settings:providers.matryoshka.saveFirst'),
  writeFailed: t('settings:providers.matryoshka.writeFailed'),
  callFailed: t('settings:embedderDefault.testFailed.call'),
  initFailed: t('settings:embedderDefault.testFailed.init'),
  saveFailed: t('settings:embedderDefault.testFailed.save'),
  stale: t('settings:save.stale'),
  probing: t('settings:providers.matryoshka.probing'),
  setMatryoshkaFailed: t('settings:immediate.failed.setMatryoshka'),
}
const BELOW_NATIVE_1536 = (offending: string) =>
  `Dimensions must be below the native 1536; remove ${offending}. Native is included automatically.`

type HarnessProps = Omit<
  MatryoshkaEditorProps,
  'nativeDim' | 'editorRef' | 'onEditorOpenChange'
> & {
  /** The native dimension before a probe; an ok probe's `dim` replaces it, as the store's re-read does. */
  initialNativeDim?: number
}

/** One row's badge at the row's right edge, as a model row places it. */
function EditorHarness({ initialNativeDim, onProbe, ...props }: HarnessProps) {
  const [nativeDim, setNativeDim] = useState(initialNativeDim)
  const probe = async () => {
    const result = await onProbe()
    if (result.ok) setNativeDim(result.dim)
    return result
  }
  return (
    <View className="w-full gap-2">
      <View className="min-h-touch w-full flex-row items-center justify-end">
        <MatryoshkaEditor {...props} nativeDim={nativeDim} onProbe={probe} />
      </View>
    </View>
  )
}

const meta: Meta<typeof EditorHarness> = {
  title: 'Compounds/AppSettings/MatryoshkaEditor',
  component: EditorHarness,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      // Room below the row for the Popover to open in.
      <View className="min-h-[520px] w-full gap-3">
        <TierMark />
        <Story />
      </View>
    ),
  ],
  args: {
    modelId: MODEL,
    detected: { embedding: true },
    override: undefined,
    initialNativeDim: 1536,
    probeDisabledReason: null,
    onProbe: fn(async (): Promise<ProviderEmbeddingDimResult> => ({ ok: true, dim: 1536, ms: 4 })),
    onWrite: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
  },
}
export default meta
type Story = StoryObj<typeof EditorHarness>

const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'

async function openEditor(scope: HTMLElement = document.body): Promise<HTMLElement> {
  await userEvent.click(within(scope).getByTestId('model-matryoshka-badge'))
  const dialog = await screen.findByRole('dialog', { name: COPY.title }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

async function expectClosed() {
  await waitFor(() => expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull(), WAIT)
}

/** The write in a form to compare: `remove` sorted, empty parts dropped. */
function writeOf(onWrite: MatryoshkaEditorProps['onWrite'], index = 0): MatryoshkaOverrideWrite {
  const call = mocked(onWrite).mock.calls[index]
  if (call === undefined) throw new Error(`onWrite has no call ${index}`)
  const [change] = call
  return {
    ...(change.set === undefined ? {} : { set: change.set }),
    ...(change.remove === undefined || change.remove.length === 0
      ? {}
      : { remove: [...change.remove].sort() }),
  }
}

/** A promise the play settles itself; `beforeEach` makes a fresh one per story. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

let heldProbe = deferred<ProviderEmbeddingDimResult>()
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

// ── The badge ──────────────────────────────────────────────────────────────

const STATES: {
  id: string
  detected: ProviderCapabilities
  override?: CapabilityOverride
  name: string
  marked: boolean
}[] = [
  {
    id: 'detected',
    detected: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [512, 256] },
    name: 'Matryoshka · 256, 512 (detected)',
    marked: false,
  },
  {
    id: 'set-by-you',
    detected: { embedding: true },
    override: { matryoshkaSupported: true, matryoshkaDims: [1024] },
    name: 'Matryoshka · 1024 (set by you)',
    marked: true,
  },
  {
    id: 'unconfigured',
    detected: { embedding: true },
    name: 'Matryoshka — click to configure',
    marked: false,
  },
  {
    id: 'disabled-by-you',
    detected: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [256] },
    override: { matryoshkaSupported: false },
    name: 'Matryoshka disabled by you — click to configure',
    marked: true,
  },
]

/** Each state names itself, as its accessible name and its web tooltip; a user state is marked. */
export const BadgeNamesItsFourStates: Story = {
  render: (args) => (
    <View className="w-full gap-3">
      {STATES.map((state) => (
        <View key={state.id} testID={`state-${state.id}`}>
          <EditorHarness {...args} detected={state.detected} override={state.override} />
        </View>
      ))}
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    for (const state of STATES) {
      const badge = within(screen.getByTestId(`state-${state.id}`)).getByTestId(
        'model-matryoshka-badge',
      )
      await expect(badge).toHaveAttribute('aria-label', state.name)
      await expect(badge.closest('[title]')).toHaveAttribute('title', state.name)
      expect(within(badge).queryByTestId('matryoshka-badge-mark') !== null).toBe(state.marked)
      expect(within(badge).queryByTestId('matryoshka-badge-warning')).toBeNull()
    }
  },
}

/** Every rung at or above the probed native: the warning tooltip and mark. */
export const BadgeWarnsWhenEveryRungIsAtOrAboveNative: Story = {
  args: { override: { matryoshkaSupported: true, matryoshkaDims: [2048, 1536] } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const badge = screen.getByTestId('model-matryoshka-badge')
    const name =
      'Matryoshka · 1536, 2048: every dimension is at or above the native 1536, so none applies — click to configure'
    await expect(badge).toHaveAttribute('aria-label', name)
    await expect(badge.closest('[title]')).toHaveAttribute('title', name)
    await expect(within(badge).getByTestId('matryoshka-badge-warning')).toHaveClass(
      'bg-warning-mark',
    )
    await expect(badge).toHaveClass('border-warning')
  },
}

// ── The native row and its probe ───────────────────────────────────────────

/** The probe sends the stored values: with the card's wire dirty, `Probe now` waits, saying why. */
export const ProbeNowWaitsForSavedProviderChanges: Story = {
  args: { initialNativeDim: undefined, probeDisabledReason: COPY.saveFirst },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await expect(within(dialog).getByText('Native dim: not probed')).toBeVisible()
    const probe = within(dialog).getByRole('button', { name: COPY.probeNow })
    expect(isDisabled(probe)).toBe(true)
    await expect(probe.closest('[title]')).toHaveAttribute('title', COPY.saveFirst)
    await expect(args.onProbe).not.toHaveBeenCalled()
  },
}

/** A failed probe shows its typed error inline and keeps the rungs typed before it. */
export const FailingProbeKeepsTheTypedRungs: Story = {
  args: {
    initialNativeDim: undefined,
    override: { matryoshkaSupported: true },
    onProbe: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 500 from /embeddings',
      }),
    ),
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.dims)
    await expect(field).toHaveValue('')
    await userEvent.type(field, '256, 512')
    await expect(within(dialog).getByText(COPY.unprobedHint)).toBeVisible()

    await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
    await expect(await within(dialog).findByText(COPY.callFailed, {}, WAIT)).toBeVisible()
    await expect(within(dialog).getByText('HTTP 500 from /embeddings')).toBeVisible()
    await expect(args.onProbe).toHaveBeenCalledTimes(1)
    await expect(within(dialog).getByLabelText(COPY.dims)).toHaveValue('256, 512')
    await expect(within(dialog).getByText('Native dim: not probed')).toBeVisible()
    await expect(dialog).toBeVisible()
  },
}

/** A stale store means the dimension landed (C2): the stale toast, never a failure line. */
export const StaleProbeShowsTheStaleCopyNotAFailure: Story = {
  args: {
    initialNativeDim: undefined,
    onProbe: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await waitFor(() => expect(toasts.read()).toEqual([['warning', COPY.stale]]), WAIT)
      expect(within(dialog).queryByText(COPY.initFailed)).toBeNull()
      expect(within(dialog).queryByText(COPY.callFailed)).toBeNull()
    } finally {
      toasts.stop()
    }
  },
}

/** A probe re-validates the rungs on the spot; reopened, the editor flags them before any edit. */
export const ProbeRevalidatesAndReopeningFlagsTheRungs: Story = {
  args: {
    initialNativeDim: undefined,
    override: { matryoshkaSupported: true, matryoshkaDims: [512, 2048] },
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    let dialog = await openEditor()
    await expect(within(dialog).getByLabelText(COPY.dims)).toHaveValue('512, 2048')
    expect(within(dialog).queryByText(BELOW_NATIVE_1536('2048'))).toBeNull()

    await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
    await expect(
      await within(dialog).findByText('Native dim: 1536 (probed)', {}, WAIT),
    ).toBeVisible()
    await expect(within(dialog).getByText(BELOW_NATIVE_1536('2048'))).toBeVisible()
    expect(isDisabled(within(dialog).getByRole('button', { name: COPY.save }))).toBe(true)
    expect(within(dialog).queryByRole('button', { name: COPY.probeNow })).toBeNull()

    await userEvent.keyboard('{Escape}')
    await expectClosed()
    dialog = await openEditor()
    await expect(within(dialog).getByText(BELOW_NATIVE_1536('2048'))).toBeVisible()
  },
}

// ── The switch, the rungs and the footer ───────────────────────────────────

/** Switched on: at least one rung, each below native; `512, 1536` on native 1536 names it. */
export const RungAtNativeDisablesSave: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const toggle = within(dialog).getByRole('switch', { name: COPY.enable })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    const save = within(dialog).getByRole('button', { name: COPY.save })
    expect(isDisabled(save)).toBe(true)
    expect(within(dialog).queryByLabelText(COPY.dims)).toBeNull()

    await userEvent.click(toggle)
    const field = within(dialog).getByLabelText(COPY.dims)
    await expect(field).toHaveValue('')
    expect(isDisabled(save)).toBe(true)
    await expect(save.closest('[title]')).toHaveAttribute('title', 'Enter at least one dimension.')

    await userEvent.type(field, '512, 1536')
    await expect(within(dialog).getByText(BELOW_NATIVE_1536('1536'))).toBeVisible()
    expect(isDisabled(save)).toBe(true)
  },
}

/** On, with rungs typed in any order: Save writes both keys, sorted, and closes. */
export const OnWritesBothKeys: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    expect(within(dialog).queryByRole('button', { name: COPY.resetToDetected })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: COPY.clear })).toBeNull()
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    await userEvent.type(within(dialog).getByLabelText(COPY.dims), '512 256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expectClosed()
    await expect(args.onWrite).toHaveBeenCalledTimes(1)
    expect(writeOf(args.onWrite)).toEqual({
      set: { matryoshkaSupported: true, matryoshkaDims: [256, 512] },
    })
  },
}

/** Off over detection that says on: an explicit false, the user's rungs removed. */
export const OffOverDetectedOnWritesFalse: Story = {
  args: { detected: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [256, 512] } },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const toggle = within(dialog).getByRole('switch', { name: COPY.enable })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(within(dialog).getByLabelText(COPY.dims)).toHaveValue('256, 512')
    const save = within(dialog).getByRole('button', { name: COPY.save })
    expect(isDisabled(save)).toBe(true)

    await userEvent.click(toggle)
    expect(isDisabled(save)).toBe(false)
    await userEvent.click(save)
    await expectClosed()
    expect(writeOf(args.onWrite)).toEqual({
      set: { matryoshkaSupported: false },
      remove: ['matryoshkaDims'],
    })
  },
}

/** Off with nothing detected on: both of the user's keys go. */
export const OffWithNothingDetectedRemovesBoth: Story = {
  args: { override: { matryoshkaSupported: true, matryoshkaDims: [256] } },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expectClosed()
    expect(writeOf(args.onWrite)).toEqual({ remove: ['matryoshkaDims', 'matryoshkaSupported'] })
  },
}

/** Over detected metadata, the secondary action is `Reset to detected`, removing both keys. */
export const ResetToDetectedRemovesBoth: Story = {
  args: {
    detected: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [256, 512] },
    override: { matryoshkaDims: [128] },
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    expect(within(dialog).queryByRole('button', { name: COPY.clear })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.resetToDetected }))
    await expectClosed()
    expect(writeOf(args.onWrite)).toEqual({ remove: ['matryoshkaDims', 'matryoshkaSupported'] })
  },
}

/** With nothing detected, the secondary action is `Clear`, removing both keys. */
export const ClearRemovesBoth: Story = {
  args: { override: { matryoshkaSupported: true, matryoshkaDims: [256] } },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    expect(within(dialog).queryByRole('button', { name: COPY.resetToDetected })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await expectClosed()
    expect(writeOf(args.onWrite)).toEqual({ remove: ['matryoshkaDims', 'matryoshkaSupported'] })
  },
}

/** A failed write keeps the editor open with its error. */
export const FailedWriteStaysOpenWithItsError: Story = {
  args: { onWrite: fn(async (): Promise<WindowWriteOutcome> => 'failed') },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    await userEvent.type(within(dialog).getByLabelText(COPY.dims), '256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await expect(await within(dialog).findByText(COPY.writeFailed, {}, WAIT)).toBeVisible()
    await expect(args.onWrite).toHaveBeenCalledTimes(1)
    await expect(dialog).toBeVisible()
  },
}

/** A running probe shows its line and holds the editor against Escape until it settles. */
export const AHeldProbeShowsItsLineAndHoldsTheEditor: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
    await expect(await within(dialog).findByText(COPY.probing, {}, WAIT)).toBeVisible()
    await expect(args.onProbe).toHaveBeenCalledTimes(1)

    await userEvent.keyboard('{Escape}')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)

    heldProbe.resolve({ ok: true, dim: 1536, ms: 4 })
    await expect(
      await within(dialog).findByText('Native dim: 1536 (probed)', {}, WAIT),
    ).toBeVisible()
    expect(within(dialog).queryByText(COPY.probing)).toBeNull()
  },
}

/** A probe that throws anything but a stale store failed its record's save, so it reads as one. */
export const AThrowingProbeReadsAsASaveFailure: Story = {
  args: {
    initialNativeDim: undefined,
    onProbe: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error('provider row vanished')
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await expect(await within(dialog).findByText(COPY.saveFailed, {}, WAIT)).toBeVisible()
      await expect(within(dialog).getByText('provider row vanished')).toBeVisible()
      expect(within(dialog).queryByText(COPY.initFailed)).toBeNull()
      expect(toasts.read()).toEqual([])
    } finally {
      toasts.stop()
    }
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
      await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
      await userEvent.type(within(dialog).getByLabelText(COPY.dims), '256')
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
      await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
      // A held editor still closes on a press of its trigger.
      await userEvent.click(screen.getByTestId('model-matryoshka-badge'))
      await expectClosed()

      heldWrite.resolve('failed')
      await waitFor(
        () => expect(toasts.read()).toEqual([['error', COPY.setMatryoshkaFailed]]),
        WAIT,
      )
    } finally {
      toasts.stop()
    }
  },
}

const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms))

const PROBE_500: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'call',
  message: 'HTTP 500 from /embeddings',
}
const UNSEEN_PROBE = 'embedder.matryoshka_probe_failed_unseen'

/** A spy on `logger.warn` counting from now: one from an earlier story may still be in place. */
function watchWarnings() {
  const warn = spyOn(logger, 'warn')
  warn.mockClear()
  return warn
}

/** A probe that fails after the editor closed has no inline line left to show, so it toasts. */
export const AProbeFailingAfterTheEditorClosedToastsAndLogs: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const warn = watchWarnings()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await waitFor(() => expect(args.onProbe).toHaveBeenCalledTimes(1), WAIT)
      await userEvent.click(screen.getByTestId('model-matryoshka-badge'))
      await expectClosed()

      heldProbe.resolve(PROBE_500)
      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.callFailed]]), WAIT)
      await settle()
      expect(toasts.read()).toEqual([['error', COPY.callFailed]])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(UNSEEN_PROBE, {
        modelId: MODEL,
        kind: 'call',
        error: 'HTTP 500 from /embeddings',
      })
    } finally {
      toasts.stop()
    }
  },
}

/** A provider's error can echo the key: the unseen failure's log redacts it, as a thrown one's does. */
export const AnUnseenProbeFailureLogsItsErrorRedacted: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
    registerProviderSecrets({ apiKey: 'sk-unseen-probe-key' })
    return () => __resetHttpCallKnownSecrets()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const warn = watchWarnings()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await waitFor(() => expect(args.onProbe).toHaveBeenCalledTimes(1), WAIT)
      await userEvent.click(screen.getByTestId('model-matryoshka-badge'))
      await expectClosed()

      heldProbe.resolve({
        ok: false,
        kind: 'init',
        message: 'Incorrect API key sk-unseen-probe-key',
      })
      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.initFailed]]), WAIT)
      expect(warn).toHaveBeenCalledWith(UNSEEN_PROBE, {
        modelId: MODEL,
        kind: 'init',
        error: 'Incorrect API key ***',
      })
    } finally {
      toasts.stop()
    }
  },
}

/** App Settings closing unmounts the editor mid-probe; its failure toasts the same way. */
export const AProbeFailingAfterTheEditorUnmountedToasts: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  render: function Render(args) {
    const [shown, setShown] = useState(true)
    return (
      <View className="w-full gap-2">
        <Pressable testID="unmount-editor" onPress={() => setShown(false)}>
          <Text>Unmount</Text>
        </Pressable>
        {shown ? <EditorHarness {...args} /> : null}
      </View>
    )
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const warn = watchWarnings()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await waitFor(() => expect(args.onProbe).toHaveBeenCalledTimes(1), WAIT)
      await userEvent.click(screen.getByTestId('unmount-editor'))
      await waitFor(() => expect(screen.queryByTestId('model-matryoshka-badge')).toBeNull(), WAIT)

      heldProbe.resolve(PROBE_500)
      await waitFor(() => expect(toasts.read()).toEqual([['error', COPY.callFailed]]), WAIT)
      expect(warn).toHaveBeenCalledWith(UNSEEN_PROBE, expect.objectContaining({ kind: 'call' }))
    } finally {
      toasts.stop()
    }
  },
}

/** A failure that lands with the editor open shows inline only. */
export const AProbeFailingWhileTheEditorIsOpenDoesNotToast: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const warn = watchWarnings()
    try {
      const dialog = await openEditor()
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.probeNow }))
      await expect(await within(dialog).findByText(COPY.probing, {}, WAIT)).toBeVisible()

      heldProbe.resolve(PROBE_500)
      await expect(await within(dialog).findByText(COPY.callFailed, {}, WAIT)).toBeVisible()
      await settle()
      expect(toasts.read()).toEqual([])
      expect(warn).not.toHaveBeenCalledWith(UNSEEN_PROBE, expect.anything())
    } finally {
      toasts.stop()
    }
  },
}

/** Reopened mid-probe, the editor shows the running line, so the failure lands inline there. */
export const AProbeFailingAfterACloseAndReopenShowsInline: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const toasts = watchToasts()
    const warn = watchWarnings()
    try {
      const first = await openEditor()
      await userEvent.click(within(first).getByRole('button', { name: COPY.probeNow }))
      await waitFor(() => expect(args.onProbe).toHaveBeenCalledTimes(1), WAIT)
      await userEvent.click(screen.getByTestId('model-matryoshka-badge'))
      await expectClosed()
      const dialog = await openEditor()
      await expect(within(dialog).getByText(COPY.probing)).toBeVisible()

      heldProbe.resolve(PROBE_500)
      await expect(await within(dialog).findByText(COPY.callFailed, {}, WAIT)).toBeVisible()
      await settle()
      expect(toasts.read()).toEqual([])
      expect(warn).not.toHaveBeenCalledWith(UNSEEN_PROBE, expect.anything())
    } finally {
      toasts.stop()
    }
  },
}

/** With no field to take it, focus lands on the switch when `Probe now` disables under it. */
export const FocusStaysInTheEditorWhenProbeNowDisables: Story = {
  args: { initialNativeDim: undefined, onProbe: fn(() => heldProbe.promise) },
  beforeEach: () => {
    heldProbe = deferred()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    expect(within(dialog).queryByLabelText(COPY.dims)).toBeNull()
    const toggle = within(dialog).getByRole('switch', { name: COPY.enable })
    const probe = within(dialog).getByRole('button', { name: COPY.probeNow })
    probe.focus()
    await expect(probe).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(await within(dialog).findByText(COPY.probing, {}, WAIT)).toBeVisible()
    await waitFor(() => expect(isDisabled(probe)).toBe(true), WAIT)
    await expect(toggle).toHaveFocus()

    heldProbe.resolve({ ok: false, kind: 'call', message: 'HTTP 500 from /embeddings' })
    await expect(await within(dialog).findByText(COPY.callFailed, {}, WAIT)).toBeVisible()
    await expect(toggle).toHaveFocus()
  },
}

/** A rung typed while Save runs is not what the write stored: the editor stays open on it. */
export const AnEditDuringAHeldSaveKeepsTheEditorOpen: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    const field = within(dialog).getByLabelText(COPY.dims)
    await userEvent.type(field, '256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.type(field, ' 512')

    heldWrite.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
    await expect(field).toHaveValue('256 512')
  },
}

/** The switch is part of the draft: flipping it during a held Save keeps the editor open too. */
export const FlippingTheSwitchDuringAHeldSaveKeepsTheEditorOpen: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const toggle = within(dialog).getByRole('switch', { name: COPY.enable })
    await userEvent.click(toggle)
    await userEvent.type(within(dialog).getByLabelText(COPY.dims), '256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.click(toggle)

    heldWrite.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
    expect(within(dialog).queryByLabelText(COPY.dims)).toBeNull()
  },
}

/** The same holds when the held write is the secondary action. */
export const AnEditDuringAHeldResetKeepsTheEditorOpen: Story = {
  args: {
    override: { matryoshkaSupported: true, matryoshkaDims: [256] },
    onWrite: fn(() => heldWrite.promise),
  },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    const field = within(dialog).getByLabelText(COPY.dims)
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.clear }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.type(field, ' 128')

    heldWrite.resolve('ok')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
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
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    const field = within(dialog).getByLabelText(COPY.dims)
    await userEvent.type(field, '256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.type(field, ' 512')

    heldWrite.resolve('stale')
    await settle()
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
  },
}

/** An edit undone before the held Save lands leaves the draft the write stored: it closes. */
export const AnEditUndoneDuringAHeldSaveClosesTheEditor: Story = {
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const dialog = await openEditor()
    await userEvent.click(within(dialog).getByRole('switch', { name: COPY.enable }))
    const field = within(dialog).getByLabelText(COPY.dims)
    await userEvent.type(field, '256')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.save }))
    await waitFor(() => expect(args.onWrite).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.type(field, ' 5{Backspace}{Backspace}')
    await expect(field).toHaveValue('256')

    heldWrite.resolve('ok')
    await expectClosed()
  },
}

// ── A write landing after a reopen ─────────────────────────────────────────

/** The store's copy of the override as a landed write leaves it: keys set or removed, empty pruned. */
function overrideAfter(
  override: CapabilityOverride | undefined,
  change: MatryoshkaOverrideWrite,
): CapabilityOverride | undefined {
  const next: CapabilityOverride = { ...override, ...change.set }
  for (const key of change.remove ?? []) delete next[key]
  return Object.keys(next).length > 0 ? next : undefined
}

/** The editor over a stored override that each landed write changes, as the store's re-read does. */
function StoringHarness({ override: initial, onWrite, ...props }: HarnessProps) {
  const [override, setOverride] = useState(initial)
  const write = async (change: MatryoshkaOverrideWrite): Promise<WindowWriteOutcome> => {
    const outcome = await onWrite(change)
    if (outcome !== 'failed') setOverride((current) => overrideAfter(current, change))
    return outcome
  }
  return <EditorHarness {...props} override={override} onWrite={write} />
}

/** Saves `256` and closes the editor on the badge while the write is held, then reopens it. */
async function reopenOverAHeldSave(
  onWrite: MatryoshkaEditorProps['onWrite'],
): Promise<HTMLElement> {
  const first = await openEditor()
  await userEvent.click(within(first).getByRole('switch', { name: COPY.enable }))
  await userEvent.type(within(first).getByLabelText(COPY.dims), '256')
  await userEvent.click(within(first).getByRole('button', { name: COPY.save }))
  await waitFor(() => expect(onWrite).toHaveBeenCalledTimes(1), WAIT)
  await userEvent.click(screen.getByTestId('model-matryoshka-badge'))
  await expectClosed()
  const reopened = await openEditor()
  await expect(within(reopened).getByRole('switch', { name: COPY.enable })).toHaveAttribute(
    'aria-checked',
    'false',
  )
  return reopened
}

/** Reopened untouched before the held Save lands, the editor follows what the write stored. */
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
        expect(screen.getByTestId('model-matryoshka-badge')).toHaveAttribute(
          'aria-label',
          'Matryoshka · 256 (set by you)',
        ),
      WAIT,
    )
    await waitFor(
      () =>
        expect(within(reopened).getByRole('switch', { name: COPY.enable })).toHaveAttribute(
          'aria-checked',
          'true',
        ),
      WAIT,
    )
    await expect(within(reopened).getByLabelText(COPY.dims)).toHaveValue('256')
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(true)
    await expect(within(reopened).getByRole('button', { name: COPY.clear })).toBeVisible()
    await expect(args.onWrite).toHaveBeenCalledTimes(1)
  },
}

/** Reopened and edited before the held Save lands, the editor keeps the user's edit. */
export const AnEditedReopenKeepsItsEditWhenAWriteLandsUnderIt: Story = {
  render: (args) => <StoringHarness {...args} />,
  args: { onWrite: fn(() => heldWrite.promise) },
  beforeEach: () => {
    heldWrite = deferred()
  },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const reopened = await reopenOverAHeldSave(args.onWrite)
    await userEvent.click(within(reopened).getByRole('switch', { name: COPY.enable }))
    await userEvent.type(within(reopened).getByLabelText(COPY.dims), '128')

    heldWrite.resolve('ok')
    await waitFor(
      () =>
        expect(screen.getByTestId('model-matryoshka-badge')).toHaveAttribute(
          'aria-label',
          'Matryoshka · 256 (set by you)',
        ),
      WAIT,
    )
    await settle()
    await expect(within(reopened).getByLabelText(COPY.dims)).toHaveValue('128')
    expect(isDisabled(within(reopened).getByRole('button', { name: COPY.save }))).toBe(false)
  },
}
