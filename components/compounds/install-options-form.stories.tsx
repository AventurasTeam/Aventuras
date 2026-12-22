import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { Controller } from 'react-hook-form'
import { View } from 'react-native'
import { expect, fn, mocked, screen, userEvent, waitFor } from 'storybook/test'

import { Input } from '@/components/ui/input'
import type { ExecutionProviderName, HfGraphOption } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { InstallOptionsForm, type InstallOptionsFormValues } from './install-options-form'

function graphOption(repoPath: string, sizeBytes: number): HfGraphOption {
  return {
    repoPath,
    sizeBytes,
    sidecars: [],
    graph: {
      url: `https://huggingface.co/Acme/Tiny-Embed/resolve/${'0'.repeat(40)}/${repoPath}`,
      fileName: 'model.onnx',
      repoPath,
      expectedSha256: 'a'.repeat(64),
      sizeBytes,
    },
  }
}

const GRAPHS: readonly HfGraphOption[] = [
  graphOption('onnx/model.onnx', 90_400_000),
  graphOption('onnx/model_quantized.onnx', 22_900_000),
]
const THREE_EPS: readonly ExecutionProviderName[] = ['cpu', 'xnnpack', 'nnapi']
const DEFAULTS: InstallOptionsFormValues = {
  modelId: 'Acme/Tiny-Embed',
  ep: 'cpu',
  documentPrefix: '',
  queryPrefix: '',
  graphRepoPath: 'onnx/model.onnx',
}

const ADVANCED = t('embedder:options.advanced')
const DOC_PREFIX = t('embedder:options.documentPrefix')
const QUERY_PREFIX = t('embedder:options.queryPrefix')
const submit = () => screen.getByTestId('embedder-options-submit')

const meta: Meta<typeof InstallOptionsForm> = {
  title: 'Compounds/InstallOptionsForm',
  component: InstallOptionsForm,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 480 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof InstallOptionsForm>

/** One graph and one provider: only the collapsed `Advanced` disclosure. */
export const AdvancedOnly: Story = {
  args: {
    defaultValues: DEFAULTS,
    graphs: [GRAPHS[0]],
    executionProviders: ['cpu'],
    submitLabel: t('embedder:options.continue'),
    onSubmit: fn(),
    onCancel: fn(),
  },
  play: async () => {
    expect(screen.queryByRole('button', { name: t('embedder:options.modelFile') })).toBeNull()
    expect(screen.queryByRole('button', { name: t('embedder:executionProvider.label') })).toBeNull()
    expect(screen.queryByRole('textbox', { name: DOC_PREFIX })).toBeNull()
    await userEvent.click(screen.getByText(ADVANCED))
    expect(await screen.findByRole('textbox', { name: DOC_PREFIX })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: QUERY_PREFIX })).toBeInTheDocument()
    expect(screen.getByText(t('embedder:options.poolingNote'))).toBeInTheDocument()
  },
}

/** Several graphs and providers: the `Model file` and `Execution provider` selects, at the defaults. */
export const GraphAndProviderSelects: Story = {
  args: {
    defaultValues: DEFAULTS,
    graphs: GRAPHS,
    executionProviders: THREE_EPS,
    submitLabel: t('embedder:options.continue'),
    onSubmit: fn(),
    onCancel: fn(),
  },
  play: async () => {
    expect(screen.getByRole('button', { name: t('embedder:options.modelFile') })).toHaveTextContent(
      t('embedder:options.graphOption', { path: 'onnx/model.onnx', size: '90 MB' }),
    )
    expect(
      screen.getByRole('button', { name: t('embedder:executionProvider.label') }),
    ).toHaveTextContent(t('embedder:executionProvider.option.cpu'))
  },
}

/** Prefixes reach `onSubmit` verbatim, trailing whitespace kept. */
export const SubmitsPrefixesVerbatim: Story = {
  args: {
    defaultValues: DEFAULTS,
    graphs: GRAPHS,
    executionProviders: THREE_EPS,
    submitLabel: t('embedder:options.continue'),
    onSubmit: fn(),
    onCancel: fn(),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText(ADVANCED))
    await userEvent.type(
      await screen.findByRole('textbox', { name: DOC_PREFIX }),
      'search_document: ',
    )
    await userEvent.type(screen.getByRole('textbox', { name: QUERY_PREFIX }), 'search_query: ')
    await userEvent.click(submit())
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalled())
    expect(mocked(args.onSubmit).mock.calls[0]?.[0]).toEqual({
      ...DEFAULTS,
      documentPrefix: 'search_document: ',
      queryPrefix: 'search_query: ',
    })
  },
}

/** The host's `canSubmit` gates the submit button. */
export const SubmitGatedByTheHost: Story = {
  args: {
    defaultValues: DEFAULTS,
    executionProviders: ['cpu'],
    submitLabel: t('embedder:options.continue'),
    canSubmit: () => false,
    onSubmit: fn(),
    onCancel: fn(),
  },
  play: async ({ args }) => {
    expect(submit()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    expect(args.onCancel).toHaveBeenCalledTimes(1)
  },
}

/** The `modelIdField` slot renders first and binds to the form; `submitTestID` renames the submit. */
export const ModelIdSlot: Story = {
  args: {
    defaultValues: { ...DEFAULTS, modelId: '' },
    graphs: GRAPHS,
    executionProviders: THREE_EPS,
    submitLabel: t('embedder:action.import'),
    submitTestID: 'embedder-import-submit',
    canSubmit: (values) => values.modelId !== '',
    modelIdField: (control) => (
      <Controller
        control={control}
        name="modelId"
        render={({ field }) => (
          <Input aria-label="Model id" value={field.value} onChangeText={field.onChange} />
        )}
      />
    ),
    onSubmit: fn(),
    onCancel: fn(),
  },
  play: async () => {
    const idField = screen.getByRole('textbox', { name: 'Model id' })
    for (const later of [
      screen.getByRole('button', { name: t('embedder:options.modelFile') }),
      screen.getByRole('button', { name: t('embedder:executionProvider.label') }),
      screen.getByText(ADVANCED),
    ]) {
      expect(idField.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const importButton = screen.getByTestId('embedder-import-submit')
    expect(screen.queryByTestId('embedder-options-submit')).toBeNull()
    expect(importButton).toHaveAttribute('aria-disabled', 'true')
    await userEvent.type(idField, 'my-org/model')
    await waitFor(() => expect(importButton).not.toHaveAttribute('aria-disabled', 'true'))
  },
}

// Shorter than the form with `Advanced` open, capped and clipped as `DialogContent` is.
const SHORT_PANEL_PX = 300
// The Input's focus ring is `ring-[3px]`, drawn outside its border.
const FOCUS_RING_PX = 3

// Long enough for a play slowed several-fold under load (CI runs plays 4-6x slower).
const SETTLE_TIMEOUT_MS = 10_000

// The disclosure animates its height open and the scroller shrinks after it: wait until the given
// elements hold still for several polls running, not just two, so a slowed frame can't pass early.
async function settled(...elements: HTMLElement[]): Promise<void> {
  let last = ''
  let stillPolls = 0
  await waitFor(
    () => {
      const layout = elements.map((el) => JSON.stringify(el.getBoundingClientRect())).join('|')
      stillPolls = layout === last ? stillPolls + 1 : 0
      last = layout
      expect(stillPolls).toBeGreaterThanOrEqual(3)
    },
    { timeout: SETTLE_TIMEOUT_MS, interval: 100 },
  )
}

function scrollerOf(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).overflowY === 'auto') return node
  }
  throw new Error('No scroll container above the field')
}

/** A short panel (keyboard up): the focused field sits above the actions; its ring clears clips. */
export const ShortPanelKeepsTheActions: Story = {
  args: {
    defaultValues: DEFAULTS,
    graphs: GRAPHS,
    executionProviders: THREE_EPS,
    submitLabel: t('embedder:options.continue'),
    onSubmit: fn(),
    onCancel: fn(),
  },
  render: (args) => (
    <View
      testID="short-panel"
      style={{ maxHeight: SHORT_PANEL_PX, overflow: 'hidden', flexDirection: 'column' }}
    >
      <InstallOptionsForm {...args} />
    </View>
  ),
  play: async () => {
    await userEvent.click(screen.getByText(ADVANCED))
    const query = await screen.findByRole('textbox', { name: QUERY_PREFIX })
    const region = query.closest<HTMLElement>('[role="region"]')
    if (region === null) throw new Error('No disclosure region above the field')
    const cancel = screen.getByRole('button', { name: t('embedder:action.cancel') })
    await settled(region, submit(), cancel)
    // The user scrolls the field into reach, then focuses it.
    query.scrollIntoView({ block: 'nearest' })
    await userEvent.click(query)
    await settled(query, submit(), cancel)

    // Asserted on the settled layout; retried only so a frame still landing can't read early,
    // and a form that breaks the rule fails every retry.
    await waitFor(
      () => {
        const panel = screen.getByTestId('short-panel').getBoundingClientRect()
        const field = query.getBoundingClientRect()
        for (const action of [submit(), cancel]) {
          const rect = action.getBoundingClientRect()
          expect(rect.top).toBeGreaterThanOrEqual(panel.top)
          expect(rect.bottom).toBeLessThanOrEqual(panel.bottom + 0.5)
          expect(field.bottom).toBeLessThanOrEqual(rect.top)
        }
        expect(field.top).toBeGreaterThanOrEqual(panel.top)
      },
      { timeout: SETTLE_TIMEOUT_MS },
    )

    const field = query.getBoundingClientRect()
    const scroller = scrollerOf(query).getBoundingClientRect()
    expect(field.left - scroller.left).toBeGreaterThanOrEqual(FOCUS_RING_PX)
    expect(scroller.right - field.right).toBeGreaterThanOrEqual(FOCUS_RING_PX)
  },
}
