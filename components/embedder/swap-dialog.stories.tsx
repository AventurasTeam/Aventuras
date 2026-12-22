import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { StrictMode, useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { embeddingTargetKey } from '@/lib/db'
import { t } from '@/lib/i18n'

import {
  SwapDialog,
  type SwapCandidate,
  type SwapDialogProps,
  type SwapTargetProbe,
} from './swap-dialog'

const LOCAL_SOURCE = t('storySettings:swap.sourceLocal')
const PROVIDER_SOURCE = 'OpenAI-compatible'

const candidates: SwapCandidate[] = [
  {
    target: { modelId: 'minilm-l6', backend: 'local' },
    label: 'MiniLM-L6 (lightweight)',
    sourceLabel: LOCAL_SOURCE,
    isCurrent: true,
  },
  {
    target: { modelId: 'bge-small', backend: 'local' },
    label: 'BGE-small-en-v1.5',
    sourceLabel: LOCAL_SOURCE,
    isCurrent: false,
  },
  {
    target: {
      modelId: 'text-embedding-3-small',
      backend: 'provider',
      providerId: 'prov-openai-compat',
    },
    label: 'text-embedding-3-small',
    sourceLabel: PROVIDER_SOURCE,
    isCurrent: false,
  },
]

const handlers = {
  onReindex: fn(),
  onTargetSelected: fn(),
  onKeep: fn(),
  onRelabel: fn(),
  onDismiss: fn(),
  targetProbes: new Map<string, SwapTargetProbe>(),
  localModels: 'ready' as const,
}

const PROVIDER_KEY = 'provider:prov-openai-compat:text-embedding-3-small'
const PROVIDER_TARGET = {
  modelId: 'text-embedding-3-small',
  backend: 'provider',
  providerId: 'prov-openai-compat',
} as const
const PROBE_FAILURE = 'Embedding endpoint answered 500'

const providerProbe = (probe: SwapTargetProbe): ReadonlyMap<string, SwapTargetProbe> =>
  new Map([[PROVIDER_KEY, probe]])

async function openProviderOptions(): Promise<void> {
  await userEvent.click(screen.getByTestId(`swap-candidate-${PROVIDER_KEY}`))
  await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
  await screen.findByTestId('swap-keep')
}

// No `tags: ['autodocs']` — every story sets `open: true` to show the
// modal state directly, so autodocs would render overlapping modals on
// the docs page. Same rationale as embedder-download-dialog.stories.tsx.
const meta: Meta<typeof SwapDialog> = {
  title: 'Compounds/Embedder/SwapDialog',
  component: SwapDialog,
  parameters: { layout: 'centered' },
}

export default meta
type Story = StoryObj<typeof meta>

// Through render rather than args, so the Map reaches the dialog as built.
function withProbes(
  probes: ReadonlyMap<string, SwapTargetProbe>,
  args: Partial<SwapDialogProps> = {},
): Pick<Story, 'args' | 'render'> {
  return {
    args: { open: true, candidates, ...handlers, ...args },
    render: (storyArgs) => <SwapDialog {...storyArgs} targetProbes={probes} />,
  }
}

export const PickPane: Story = {
  args: { open: true, candidates, ...handlers },
}

const providerOnly = candidates.filter((candidate) => candidate.target.backend === 'provider')

/** No local rows yet: the list says the installed models are still being checked. */
export const LocalModelsLoading: Story = {
  args: { open: true, candidates: providerOnly, ...handlers, localModels: 'loading' },
  play: async () => {
    expect(await screen.findByText(t('storySettings:swap.localModelsLoading'))).toBeInTheDocument()
    expect(screen.getByTestId(`swap-candidate-${PROVIDER_KEY}`)).toBeInTheDocument()
  },
}

/** A failed listing: the failed copy in place of the local rows, and no retry in the dialog. */
export const LocalModelsFailed: Story = {
  args: { open: true, candidates: providerOnly, ...handlers, localModels: 'failed' },
  play: async () => {
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(t('storySettings:swap.localModelsFailed'))).toBeInTheDocument()
    expect(within(dialog).queryByText(t('storySettings:swap.localModelsLoading'))).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /retry/i })).toBeNull()
    expect(within(dialog).getByTestId(`swap-candidate-${PROVIDER_KEY}`)).toBeInTheDocument()
  },
}

/** A ready listing says nothing about it. */
export const LocalModelsReadySaysNothing: Story = {
  args: { open: true, candidates, ...handlers },
  play: async () => {
    await screen.findByTestId('swap-candidate-local:bge-small')
    expect(screen.queryByTestId('swap-local-models')).toBeNull()
  },
}

export const CurrentCandidateUnselectable: Story = {
  args: { open: true, candidates, ...handlers },
  play: async () => {
    const current = screen.getByTestId('swap-candidate-local:minilm-l6')
    expect(current).toHaveAttribute('aria-disabled', 'true')

    // The row is `pointer-events: none`, so userEvent's actionability
    // check refuses the click outright — that's the disabled gate working.
    await expect(userEvent.click(current)).rejects.toThrow(/pointer-events/)
    expect(screen.getByRole('button', { name: t('storySettings:swap.next') })).toBeDisabled()
  },
}

export const OptionsPane: Story = {
  args: { open: true, candidates, ...handlers },
  play: async () => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeInTheDocument())
    expect(screen.getByText('Switch to BGE-small-en-v1.5')).toBeInTheDocument()
  },
}

export const SelectionAnnouncesWholeTarget: Story = {
  args: { open: true, candidates, ...handlers },
  play: async ({ args }) => {
    await userEvent.click(
      screen.getByTestId('swap-candidate-provider:prov-openai-compat:text-embedding-3-small'),
    )
    expect(args.onTargetSelected).toHaveBeenCalledWith({
      modelId: 'text-embedding-3-small',
      backend: 'provider',
      providerId: 'prov-openai-compat',
    })
  },
}

export const ReindexFires: Story = {
  args: { open: true, candidates, ...handlers },
  play: async ({ args }) => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await userEvent.click(await screen.findByTestId('swap-reindex'))
    await waitFor(() =>
      expect(args.onReindex).toHaveBeenCalledWith({ modelId: 'bge-small', backend: 'local' }),
    )
  },
}

export const KeepFires: Story = {
  args: { open: true, candidates, ...handlers },
  play: async ({ args }) => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await userEvent.click(await screen.findByTestId('swap-keep'))
    await waitFor(() => expect(args.onKeep).toHaveBeenCalledTimes(1))
  },
}

export const RelabelShowsDisclaimer: Story = {
  // A provider target's commits wait on its probe.
  ...withProbes(providerProbe({ status: 'ready' })),
  play: async ({ args }) => {
    await userEvent.click(
      screen.getByTestId('swap-candidate-provider:prov-openai-compat:text-embedding-3-small'),
    )
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    expect(screen.getByText(t('storySettings:swap.relabelDisclaimer'))).toBeInTheDocument()
    await userEvent.click(await screen.findByTestId('swap-relabel'))
    await waitFor(() =>
      expect(args.onRelabel).toHaveBeenCalledWith({
        modelId: 'text-embedding-3-small',
        backend: 'provider',
        providerId: 'prov-openai-compat',
      }),
    )
  },
}

export const InitialTargetOpensOnOptions: Story = {
  args: {
    open: true,
    candidates,
    ...handlers,
    onTargetSelected: fn(),
    initialTargetKey: 'local:bge-small',
  },
  play: async ({ args }) => {
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeInTheDocument())
    expect(screen.getByText('Switch to BGE-small-en-v1.5')).toBeInTheDocument()
    expect(args.onTargetSelected).toHaveBeenCalledTimes(1)
    expect(args.onTargetSelected).toHaveBeenCalledWith({ modelId: 'bge-small', backend: 'local' })
  },
}

export const InitialTargetOnCurrentIsIgnored: Story = {
  args: {
    open: true,
    candidates,
    ...handlers,
    onTargetSelected: fn(),
    initialTargetKey: 'local:minilm-l6',
  },
  play: async ({ args }) => {
    expect(await screen.findByTestId('swap-candidate-local:minilm-l6')).toBeInTheDocument()
    expect(screen.queryByTestId('swap-reindex')).not.toBeInTheDocument()
    // A pre-seat onto the current row would already have announced it before this pick.
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    expect(args.onTargetSelected).toHaveBeenCalledTimes(1)
    expect(args.onTargetSelected).toHaveBeenCalledWith({ modelId: 'bge-small', backend: 'local' })
  },
}

// StrictMode double-runs mount effects only for a subtree placed inside it, and the
// story's first commit places Storybook's own wrappers; so the strict subtree mounts later.
function StrictMountHarness(props: SwapDialogProps) {
  const [mounted, setMounted] = useState(false)
  return (
    <View className="gap-3">
      <Button testID="mount-strict" onPress={() => setMounted(true)}>
        <Text>Mount</Text>
      </Button>
      {mounted ? (
        <StrictMode>
          <SwapDialog {...props} />
        </StrictMode>
      ) : null}
    </View>
  )
}

// The second mount pass re-runs the reset; the pre-seat must still be free to re-seat.
export const InitialTargetSurvivesStrictMode: Story = {
  args: {
    open: true,
    candidates,
    ...handlers,
    onTargetSelected: fn(),
    initialTargetKey: 'local:bge-small',
  },
  render: (args) => <StrictMountHarness {...args} />,
  play: async ({ args }) => {
    await userEvent.click(screen.getByTestId('mount-strict'))
    expect(await screen.findByTestId('swap-reindex')).toBeInTheDocument()
    expect(screen.getByText('Switch to BGE-small-en-v1.5')).toBeInTheDocument()
    // Once per mount pass.
    expect(args.onTargetSelected).toHaveBeenCalledTimes(2)
    expect(args.onTargetSelected).toHaveBeenLastCalledWith({
      modelId: 'bge-small',
      backend: 'local',
    })
  },
}

export const BackReturnsToPickPane: Story = {
  args: { open: true, candidates, ...handlers },
  play: async () => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await waitFor(() =>
      expect(screen.getByTestId('swap-candidate-local:bge-small')).toBeInTheDocument(),
    )
  },
}

export const CancelFromPickPane: Story = {
  args: { open: true, candidates, ...handlers },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.cancel') }))
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalledTimes(1))
  },
}

// Owns `open` itself so the play function can close and reopen the real
// dialog instance — the reset-on-reopen effect only fires on a genuine
// closed→open transition, which a fixed `open: true` arg can't exercise.
function ReopenHarness(props: Omit<SwapDialogProps, 'open' | 'onDismiss'>) {
  const [open, setOpen] = useState(true)
  return (
    <View className="gap-3">
      <Button testID="reopen-trigger" onPress={() => setOpen(true)}>
        <Text>Reopen</Text>
      </Button>
      <SwapDialog {...props} open={open} onDismiss={() => setOpen(false)} />
    </View>
  )
}

export const ReopenResetsPickPane: Story = {
  render: () => (
    <ReopenHarness
      candidates={candidates}
      localModels="ready"
      onReindex={fn()}
      onKeep={fn()}
      onRelabel={fn()}
      targetProbes={new Map()}
    />
  ),
  play: async () => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.cancel') }))
    await waitFor(() => expect(screen.queryByTestId('swap-reindex')).not.toBeInTheDocument())

    await userEvent.click(screen.getByTestId('reopen-trigger'))
    await waitFor(() =>
      expect(screen.getByTestId('swap-candidate-local:bge-small')).toBeInTheDocument(),
    )

    for (const candidate of candidates) {
      expect(
        screen.getByTestId(`swap-candidate-${embeddingTargetKey(candidate.target)}`),
      ).toHaveAttribute('aria-checked', 'false')
    }
    expect(screen.getByRole('button', { name: t('storySettings:swap.next') })).toBeDisabled()
  },
}

// Owns `candidates` so a play can land the provider row after the dialog has opened.
function CandidatesHarness(props: Omit<SwapDialogProps, 'open' | 'onDismiss' | 'candidates'>) {
  const [list, setList] = useState(() => candidates.slice(0, 2))
  return (
    <View className="gap-3">
      <Button testID="add-target" onPress={() => setList(candidates)}>
        <Text>Add target</Text>
      </Button>
      <SwapDialog {...props} open candidates={list} onDismiss={() => {}} />
    </View>
  )
}

// Stands in for an async list refresh, which the modal's pointer-events block can't stop.
const addTarget = () => userEvent.click(screen.getByTestId('add-target'), { pointerEventsCheck: 0 })

export const LateTargetKeepsTheUsersPick: Story = {
  args: { ...handlers, onTargetSelected: fn(), initialTargetKey: PROVIDER_KEY },
  render: (args) => <CandidatesHarness {...args} />,
  play: async ({ args }) => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await addTarget()

    expect(screen.getByTestId(`swap-candidate-${PROVIDER_KEY}`)).toBeInTheDocument()
    expect(args.onTargetSelected).toHaveBeenCalledTimes(1)
    expect(args.onTargetSelected).toHaveBeenCalledWith({ modelId: 'bge-small', backend: 'local' })
    expect(screen.getByTestId('swap-candidate-local:bge-small')).toHaveAttribute(
      'aria-checked',
      'true',
    )
  },
}

export const RefreshAfterBackStaysOnPick: Story = {
  args: { ...handlers, onTargetSelected: fn(), initialTargetKey: 'local:bge-small' },
  render: (args) => <CandidatesHarness {...args} />,
  play: async ({ args }) => {
    await screen.findByTestId('swap-reindex')
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await addTarget()

    expect(args.onTargetSelected).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId(`swap-candidate-${PROVIDER_KEY}`)).toBeInTheDocument()
    expect(screen.queryByTestId('swap-reindex')).not.toBeInTheDocument()
  },
}

// The candidate list is whatever is installed on disk, not the download catalog —
// `getCatalogEntry(...)?.displayName ?? model.id` in memory-panel.tsx exists precisely
// because a sideloaded model has no catalog row. Nothing bounds its length.
const manyCandidates: SwapCandidate[] = Array.from({ length: 14 }, (_, i) => ({
  target: { modelId: `model-${i}`, backend: 'local' as const },
  label: `Embedding model ${i + 1}`,
  sourceLabel: LOCAL_SOURCE,
  isCurrent: i === 0,
}))

export const ManyCandidatesKeepActionsPinned: Story = {
  args: { open: true, candidates: manyCandidates, ...handlers },
  play: async () => {
    const panel = screen.getByRole('alertdialog')
    expect(panel.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight * 0.9 + 1)

    const next = screen.getByRole('button', { name: t('storySettings:swap.next') })
    const cancel = screen.getByRole('button', { name: t('storySettings:swap.cancel') })

    let scroller: HTMLElement | null = null
    for (
      let el = screen.getByTestId('swap-candidate-local:model-0').parentElement;
      el != null && el !== panel;
      el = el.parentElement
    ) {
      const overflowY = getComputedStyle(el).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') {
        scroller = el
        break
      }
    }
    expect(scroller).not.toBeNull()
    expect(scroller!.scrollHeight).toBeGreaterThan(scroller!.clientHeight)

    // The stage panes render body only; the footer is the content's own child.
    expect(scroller!.contains(next)).toBe(false)
    expect(scroller!.contains(cancel)).toBe(false)

    const before = [next, cancel].map((el) => el.getBoundingClientRect().top)
    scroller!.scrollTop = scroller!.scrollHeight
    const after = [next, cancel].map((el) => el.getBoundingClientRect().top)
    expect(after[0]).toBeCloseTo(before[0], 0)
    expect(after[1]).toBeCloseTo(before[1], 0)
  },
}

export const ProbingProviderTargetGatesCommits: Story = {
  ...withProbes(providerProbe({ status: 'probing' })),
  play: async () => {
    await openProviderOptions()
    expect(
      within(screen.getByRole('alertdialog')).getByText(t('storySettings:swap.probing')),
    ).toBeInTheDocument()
    const reindex = screen.getByTestId('swap-reindex')
    expect(reindex).toBeDisabled()
    // RN-Web drops accessibilityHint, so the reason reaches the page as the tooltip's title.
    expect(reindex.closest('[title]')).toHaveAttribute('title', t('storySettings:swap.probing'))
    expect(screen.getByTestId('swap-relabel')).toBeDisabled()
    expect(screen.getByTestId('swap-keep')).not.toBeDisabled()
  },
}

export const ProviderTargetWithNoEntryReadsAsProbing: Story = {
  args: { open: true, candidates, ...handlers },
  play: async () => {
    await openProviderOptions()
    expect(screen.getByText(t('storySettings:swap.probing'))).toBeInTheDocument()
    expect(screen.getByTestId('swap-reindex')).toBeDisabled()
    expect(screen.getByTestId('swap-relabel')).toBeDisabled()
    expect(screen.getByTestId('swap-keep')).not.toBeDisabled()
  },
}

export const FailedProbeShowsTheErrorAndKeepsCommitsDisabled: Story = {
  ...withProbes(
    providerProbe({ status: 'failed', failure: { kind: 'call', message: PROBE_FAILURE } }),
  ),
  play: async () => {
    await openProviderOptions()
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(PROBE_FAILURE)).toBeInTheDocument()
    expect(
      within(dialog).getByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    expect(within(dialog).queryByText(t('storySettings:swap.probing'))).not.toBeInTheDocument()
    expect(screen.getByTestId('swap-reindex')).toBeDisabled()
    expect(screen.getByTestId('swap-relabel')).toBeDisabled()
    expect(screen.getByTestId('swap-keep')).not.toBeDisabled()
  },
}

// A disabled control is `pointer-events: none`, so this is the title a hover at its centre shows.
function hoveredReason(control: HTMLElement): string | null {
  const rect = control.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
  return hit?.closest('[title]')?.getAttribute('title') ?? null
}

export const FailedProbeGivesTheDisabledCommitsItsReason: Story = {
  ...withProbes(
    providerProbe({ status: 'failed', failure: { kind: 'call', message: PROBE_FAILURE } }),
  ),
  play: async () => {
    await openProviderOptions()
    const reason = t('storySettings:swap.probeFailed')
    for (const id of ['swap-reindex', 'swap-relabel']) {
      const control = screen.getByTestId(id)
      control.scrollIntoView({ block: 'center' })
      expect(control).toBeDisabled()
      expect(hoveredReason(control)).toBe(reason)
    }
    expect(screen.getByTestId('swap-keep').closest('[title]')).toBeNull()
  },
}

export const ReadyProbeGivesTheCommitsNoReason: Story = {
  ...withProbes(providerProbe({ status: 'ready' })),
  play: async () => {
    await openProviderOptions()
    for (const id of ['swap-reindex', 'swap-relabel']) {
      const control = screen.getByTestId(id)
      expect(control).not.toBeDisabled()
      expect(control.closest('[title]')).toBeNull()
    }
  },
}

export const ReadyProbeEnablesCommits: Story = {
  ...withProbes(providerProbe({ status: 'ready' })),
  play: async ({ args }) => {
    await openProviderOptions()
    expect(screen.queryByText(t('storySettings:swap.probing'))).not.toBeInTheDocument()
    expect(screen.getByTestId('swap-relabel')).not.toBeDisabled()
    await userEvent.click(screen.getByTestId('swap-reindex'))
    await waitFor(() => expect(args.onReindex).toHaveBeenCalledWith(PROVIDER_TARGET))
  },
}

export const ReadyProbeStillHonorsTheGenerationGate: Story = {
  // Blocked rows can't be picked, so the target arrives by the open's seat.
  ...withProbes(providerProbe({ status: 'ready' }), {
    initialTargetKey: PROVIDER_KEY,
    disabled: true,
    disabledReason: t('generationGate.inFlight'),
  }),
  play: async () => {
    const reindex = await screen.findByTestId('swap-reindex')
    expect(reindex).toBeDisabled()
    expect(reindex.closest('[title]')).toHaveAttribute('title', t('generationGate.inFlight'))
    expect(screen.getByTestId('swap-relabel')).toBeDisabled()
  },
}

export const LocalTargetIsNeverGated: Story = {
  ...withProbes(new Map()),
  play: async () => {
    await userEvent.click(screen.getByTestId('swap-candidate-local:bge-small'))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    expect(await screen.findByTestId('swap-reindex')).not.toBeDisabled()
    expect(screen.getByTestId('swap-relabel')).not.toBeDisabled()
    expect(screen.queryByText(t('storySettings:swap.probing'))).not.toBeInTheDocument()
  },
}

// The host reruns a failed probe on the next press, so a press on the picked row must reach it.
export const RepickingTheSameTargetAnnouncesItAgain: Story = {
  args: { open: true, candidates, ...handlers, onTargetSelected: fn() },
  play: async ({ args }) => {
    const row = screen.getByTestId(`swap-candidate-${PROVIDER_KEY}`)
    await userEvent.click(row)
    await userEvent.click(row)
    expect(args.onTargetSelected).toHaveBeenCalledTimes(2)
    expect(args.onTargetSelected).toHaveBeenLastCalledWith(PROVIDER_TARGET)
  },
}
