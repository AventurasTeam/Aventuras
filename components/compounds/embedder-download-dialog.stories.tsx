import { PortalHost } from '@rn-primitives/portal'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import {
  EMBEDDER_CATALOG,
  type DownloadPlanRow,
  type ExecutionProviderName,
  type HfGraphOption,
  type ResolvedHfModel,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { themes } from '@/lib/themes'

import {
  EmbedderDownloadDialogView,
  type EmbedderDownloadDialogViewProps,
} from './embedder-download-dialog'
import type {
  AcceptedLicense,
  DialogState,
  FailReason,
  HfSeed,
  ImportBundle,
  ImportValues,
  ModelMeta,
  ResolveFailCause,
} from './embedder-download-dialog-machine'

const sampleMeta: ModelMeta = {
  displayName: 'MiniLM-L6 (lightweight)',
  source: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2',
  revision: 'abc123def456',
  sizeBytes: 25_000_000,
  fileCount: 4,
}

const HF_ID = 'Acme/Tiny-Embed'
const HF_REVISION = '0123456789abcdef0123456789abcdef01234567'

const hfMeta: ModelMeta = {
  displayName: HF_ID,
  source: `https://huggingface.co/${HF_ID}`,
  revision: HF_REVISION,
  sizeBytes: 91_111_000,
  fileCount: 4,
}

function planRow(
  repoPath: string,
  fileName: string,
  sizeBytes: number,
  expectedSha256: string | null,
): DownloadPlanRow {
  return {
    url: `https://huggingface.co/${HF_ID}/resolve/${HF_REVISION}/${repoPath}`,
    fileName,
    repoPath,
    expectedSha256,
    sizeBytes,
  }
}

function graphOption(repoPath: string, sizeBytes: number): HfGraphOption {
  return {
    repoPath,
    sizeBytes,
    sidecars: [],
    graph: planRow(repoPath, 'model.onnx', sizeBytes, 'a'.repeat(64)),
  }
}

const HF_GRAPHS: ResolvedHfModel['graphs'] = [
  graphOption('onnx/model.onnx', 90_400_000),
  graphOption('onnx/model_quantized.onnx', 22_900_000),
]

function hfSeed(graphs: ResolvedHfModel['graphs']): HfSeed {
  return {
    model: {
      id: HF_ID,
      revision: HF_REVISION,
      sourceUrl: `https://huggingface.co/${HF_ID}`,
      coreFiles: [
        planRow('config.json', 'config.json', 700, null),
        planRow('tokenizer.json', 'tokenizer.json', 710_000, null),
        planRow('tokenizer_config.json', 'tokenizer_config.json', 300, null),
      ],
      graphs,
    },
    options: { ep: 'cpu', documentPrefix: '', queryPrefix: '', graphRepoPath: graphs[0].repoPath },
  }
}

const HF_ACCEPTED: AcceptedLicense = { text: '', name: '', kind: 'model-card' }

const sampleBundle: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model_quantized.onnx', sizeBytes: 42_000_000 },
    { name: 'config.json', sizeBytes: 1_000 },
    { name: 'tokenizer.json', sizeBytes: 1_200_000 },
    { name: 'tokenizer_config.json', sizeBytes: 3_000 },
  ],
}

// The pattern's wireframe sizes: a sub-MB file reads in KB, a small MB one keeps a decimal.
const SAMPLE_FILE_SIZES: Record<string, string> = {
  'model_quantized.onnx': '42 MB',
  'config.json': '1 KB',
  'tokenizer.json': '1.2 MB',
  'tokenizer_config.json': '3 KB',
}

const emptyImport: ImportValues = {
  modelId: '',
  options: { ep: 'cpu', documentPrefix: '', queryPrefix: '' },
}

const APACHE_2 = `Apache License
Version 2.0, January 2004

http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION
…`

const LONG_LICENSE = APACHE_2.repeat(20)

const THREE_EPS: readonly ExecutionProviderName[] = ['cpu', 'xnnpack', 'nnapi']

const DIALOG_WAIT = { timeout: 5000 }

// Fresh spies per story, so a play's call assertions see only its own story's calls.
function handlers() {
  return {
    onAcceptLicense: fn(),
    onDeclineLicense: fn(),
    onSubmitHfInput: fn(),
    onConfirmOptions: fn(),
    onConfirmImport: fn(),
    onUseCurated: fn(),
    onCancel: fn(),
    onRetry: fn(),
    onClose: fn(),
    onOpenChange: fn(),
  }
}

// No `tags: ['autodocs']`: every story sets `open: true`, so autodocs would render N
// overlapping modals on the docs page. Canvas (one story at a time) is the intended view.
const meta: Meta<typeof EmbedderDownloadDialogView> = {
  title: 'Compounds/EmbedderDownloadDialog',
  component: EmbedderDownloadDialogView,
  parameters: { layout: 'centered' },
}
export default meta
type Story = StoryObj<typeof EmbedderDownloadDialogView>

const story = (state: DialogState, over: Partial<EmbedderDownloadDialogViewProps> = {}): Story => ({
  args: {
    open: true,
    state,
    executionProviders: THREE_EPS,
    findCollision: () => null,
    ...handlers(),
    ...over,
  },
})

/** An unsafe id is refused inline before any request; a model URL resolves to its id. */
export const HfInput_Validates: Story = {
  ...story({ kind: 'hf-input' }),
  play: async ({ args }) => {
    const input = await screen.findByTestId('embedder-hf-input', {}, DIALOG_WAIT)
    const proceed = () => screen.getByRole('button', { name: t('embedder:action.continue') })
    expect(proceed()).toHaveAttribute('aria-disabled', 'true')

    await userEvent.type(input, '../escape')
    expect(await screen.findByText(t('embedder:hf.invalidId'))).toBeInTheDocument()
    expect(proceed()).toHaveAttribute('aria-disabled', 'true')

    await userEvent.clear(input)
    await userEvent.type(input, 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/main')
    await waitFor(() =>
      expect(screen.queryByText(t('embedder:hf.invalidId'))).not.toBeInTheDocument(),
    )
    expect(proceed()).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(proceed())
    expect(args.onSubmitHfInput).toHaveBeenCalledWith('Xenova/all-MiniLM-L6-v2')
  },
}
export const Resolving = story({ kind: 'resolving', input: 'Xenova/all-MiniLM-L6-v2' })
export const CardFetch = story({ kind: 'card-fetch', meta: sampleMeta })
export const License_Apache = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText: APACHE_2,
  licenseName: 'Apache 2.0',
  licenseKind: 'license',
  variant: 'catalog',
})
/** A card with no license: canon's no-license copy, and `Accept` stays enabled. */
export const License_NoLicense: Story = {
  ...story({
    kind: 'license',
    meta: hfMeta,
    licenseText: '# Tiny Embed\n\nA small sentence-embedding model.',
    licenseName: '',
    licenseKind: 'model-card',
    variant: 'hf-id',
    hf: hfSeed(HF_GRAPHS),
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:title.install', { model: HF_ID }) },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:license.noLicenseWarning'))).toBeInTheDocument()
    const accept = within(dialog).getByRole('button', { name: t('embedder:action.accept') })
    expect(accept).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(accept)
    expect(args.onAcceptLicense).toHaveBeenCalledTimes(1)
  },
}
export const License_LongText = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText: LONG_LICENSE,
  licenseName: 'Apache 2.0',
  licenseKind: 'license',
  variant: 'catalog',
})
export const License_ModelCardFallback: Story = {
  ...story({
    kind: 'license',
    meta: sampleMeta,
    licenseText:
      '# EmbeddingGemma\n\nModel card body shown when no standard license text exists.\n\n' +
      '| Metric | Score |\n| --- | --- |\n| MTEB | 61.2 |\n| Params | 300M |\n\n' +
      'Embedded HTML also renders:\n\n' +
      '<table><tr><th>Dim</th><th>Storage</th></tr><tr><td>768</td><td>3 KB/row</td></tr></table>\n\n' +
      '[Terms link](https://ai.google.dev/gemma/terms) routes through the host.',
    licenseName: 'gemma',
    licenseKind: 'model-card',
    licenseLink: 'https://ai.google.dev/gemma/terms',
    variant: 'catalog',
  }),
  play: async () => {
    const link = await screen.findByRole('link', { name: t('embedder:license.viewTerms') })
    // default-light's --fg-primary.
    const label = getComputedStyle(screen.getByText(t('embedder:license.viewTerms')))
    await expect(label.color).toBe('rgb(10, 10, 10)')
    await expect(label.textDecorationLine).toBe('underline')
    await expect(link).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-focus-ring')

    const inCard = await screen.findByRole('link', { name: 'Terms link' })
    const style = () => getComputedStyle(inCard)
    await expect(style().color).toBe('rgb(10, 10, 10)')
    await expect(style().textDecorationLine).toBe('underline')
    inCard.focus()
    // default-light's --focus-ring.
    await waitFor(() => expect(style().outlineColor).toBe('rgb(37, 99, 235)'))
    await expect(style().outlineStyle).toBe('solid')
    await expect(style().outlineWidth).toBe('2px')
  },
}
// touch.md → Touch-target floor: a phone's only way to the terms is a control of its own.
const termsLinkStory = (viewport: string, height: number): Story => ({
  ...License_ModelCardFallback,
  globals: { viewport: { value: viewport } },
  play: async () => {
    const link = await screen.findByRole(
      'link',
      { name: t('embedder:license.viewTerms') },
      DIALOG_WAIT,
    )
    const notice = screen.getByText(t('embedder:license.modelCardNotice'), { exact: false })
    const box = () => link.getBoundingClientRect()
    await waitFor(() => expect(box().height).toBe(height))
    await expect(box().top).toBeGreaterThanOrEqual(notice.getBoundingClientRect().bottom)
    // As wide as its label, so the rest of the line isn't a target.
    await expect(box().width).toBeLessThan(notice.getBoundingClientRect().width)
  },
})

export const License_TermsLinkPhone: Story = termsLinkStory('phone390', 44)

export const License_TermsLinkDesktop: Story = termsLinkStory('desktop', 20)

const EP_PICKER_TITLE = t('embedder:title.epPicker', { model: HF_ID })
const DOC_PREFIX = t('embedder:options.documentPrefix')

// embedder-download.md → Mobile behaviour: the footer is reachable at every size.
async function expectFooterInPanel(labels: readonly string[]): Promise<void> {
  const panel = await screen.findByRole('dialog', {}, DIALOG_WAIT)
  for (const name of labels) {
    const button = within(panel).getByRole('button', { name })
    await waitFor(() => {
      const box = button.getBoundingClientRect()
      const frame = panel.getBoundingClientRect()
      expect(box.height).toBe(44)
      expect(box.top).toBeGreaterThanOrEqual(frame.top)
      expect(box.bottom).toBeLessThanOrEqual(frame.bottom)
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
    })
  }
}

/** Fails when something else is painted over the element's middle. */
function expectUncovered(element: Element): void {
  const box = element.getBoundingClientRect()
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  expect(element.contains(hit)).toBe(true)
}

/** The scroller holding the source, revision and size lines. */
function licenseFacts(): HTMLElement {
  let node: HTMLElement | null = screen.getByText(t('embedder:license.sourceLabel').trim(), {
    exact: false,
  })
  while (node !== null && !/auto|scroll/.test(getComputedStyle(node).overflowY)) {
    node = node.parentElement
  }
  if (node === null) throw new Error('the license facts are in no scroller')
  return node
}

/** Fails unless the field's label, the whole field and its focus ring show in the step's scroller. */
async function expectFieldInSight(field: HTMLElement): Promise<void> {
  await waitFor(() => {
    const box = field.getBoundingClientRect()
    let node = field.parentElement
    while (node !== null && !/auto|scroll/.test(getComputedStyle(node).overflowY)) {
      node = node.parentElement
    }
    expect(node).not.toBeNull()
    const scroller = node!.getBoundingClientRect()
    const label = screen.getByText(field.getAttribute('aria-label')!).getBoundingClientRect()
    expect(label.top).toBeGreaterThanOrEqual(scroller.top)
    // The ring is 3 px and a scroller cuts what passes its edge.
    expect(box.top - scroller.top).toBeGreaterThanOrEqual(3)
    expect(scroller.bottom - box.bottom).toBeGreaterThanOrEqual(3)
    expect(box.left - scroller.left).toBeGreaterThanOrEqual(3)
    expect(scroller.right - box.right).toBeGreaterThanOrEqual(3)
    for (const y of [box.top + 2, box.bottom - 2]) {
      const hit = document.elementFromPoint(box.left + box.width / 2, y)
      expect(field.contains(hit)).toBe(true)
    }
  })
}

// Web has no soft keyboard: the window here is the room one leaves on a phone.
const keyboardUpStory = (
  base: Story,
  labels: readonly string[],
  field: () => Promise<HTMLElement>,
): Story => ({
  ...base,
  globals: { viewport: { value: 'keyboardUp320' } },
  play: async () => {
    await expect({ width: window.innerWidth, height: window.innerHeight }).toEqual({
      width: 320,
      height: 284,
    })
    await expectFooterInPanel(labels)
    const input = await field()
    // `Advanced` animates open, and a focus mid-way scrolls its clip instead of the step.
    await Promise.all(document.getAnimations().map((animation) => animation.finished))
    // Focused anew: a focus that moves scrolls the field into view, the dialog's own on open doesn't.
    input.blur()
    input.focus()
    await expect(input).toHaveFocus()
    await expectFieldInSight(input)
    await expectFooterInPanel(labels)
  },
})

const licenseFitStory = (
  base: Story,
  viewport: 'phone360' | 'mobile1',
  size: { width: number; height: number },
  factsScroll: boolean,
): Story => ({
  ...base,
  globals: { viewport: { value: viewport } },
  play: async () => {
    await expect({ width: window.innerWidth, height: window.innerHeight }).toEqual(size)
    await expectFooterInPanel([t('embedder:action.decline'), t('embedder:action.accept')])
    const link = screen.queryByRole('link', { name: t('embedder:license.viewTerms') })
    if (link !== null) expectUncovered(link)
    // The license region gives way before the facts above it do.
    const facts = licenseFacts()
    await expect(facts.scrollHeight > facts.clientHeight + 1).toBe(factsScroll)
    // It stops at its floor: the region stands right after the facts.
    const region = facts.nextElementSibling
    await expect(region?.getBoundingClientRect().height).toBeGreaterThanOrEqual(96)
  },
})

const PHONE_360 = { width: 360, height: 800 }
const SMALL_PHONE = { width: 320, height: 568 }

export const License_ModelCardPhone360: Story = licenseFitStory(
  License_ModelCardFallback,
  'phone360',
  PHONE_360,
  false,
)
export const License_ModelCardSmallPhone: Story = licenseFitStory(
  License_ModelCardFallback,
  'mobile1',
  SMALL_PHONE,
  true,
)
export const License_LongTextSmallPhone: Story = licenseFitStory(
  License_LongText,
  'mobile1',
  SMALL_PHONE,
  false,
)

/** Several graphs and providers: both selects at their defaults, prefixes behind `Advanced`. */
export const EpPicker_GraphsAndAdvanced: Story = {
  ...story({ kind: 'ep-picker', meta: hfMeta, hf: hfSeed(HF_GRAPHS), license: HF_ACCEPTED }),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: EP_PICKER_TITLE }, DIALOG_WAIT)
    expect(
      within(dialog).getByRole('button', { name: t('embedder:options.modelFile') }),
    ).toHaveTextContent(
      t('embedder:options.graphOption', { path: 'onnx/model.onnx', size: '90 MB' }),
    )
    expect(
      within(dialog).getByRole('button', { name: t('embedder:executionProvider.label') }),
    ).toHaveTextContent(t('embedder:executionProvider.option.cpu'))
    expect(within(dialog).queryByRole('textbox', { name: DOC_PREFIX })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByText(t('embedder:options.advanced')))
    expect(await within(dialog).findByRole('textbox', { name: DOC_PREFIX })).toBeInTheDocument()
    expect(
      within(dialog).getByRole('textbox', { name: t('embedder:options.queryPrefix') }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(t('embedder:options.poolingNote'))).toBeInTheDocument()
  },
}

/** One graph and one provider: only `Advanced`. */
export const EpPicker_OneGraphOneProvider: Story = {
  ...story(
    { kind: 'ep-picker', meta: hfMeta, hf: hfSeed([HF_GRAPHS[0]]), license: HF_ACCEPTED },
    { executionProviders: ['cpu'] },
  ),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: EP_PICKER_TITLE }, DIALOG_WAIT)
    expect(within(dialog).getByText(t('embedder:options.advanced'))).toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: t('embedder:options.modelFile') }),
    ).not.toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: t('embedder:executionProvider.label') }),
    ).not.toBeInTheDocument()
  },
}

/** `Continue` hands the picked graph and the prefix, verbatim, to the container. */
export const EpPicker_SubmitsOptions: Story = {
  ...story({ kind: 'ep-picker', meta: hfMeta, hf: hfSeed(HF_GRAPHS), license: HF_ACCEPTED }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole('dialog', { name: EP_PICKER_TITLE }, DIALOG_WAIT)
    await userEvent.click(
      within(dialog).getByRole('button', { name: t('embedder:options.modelFile') }),
    )
    await userEvent.click(await screen.findByRole('option', { name: /model_quantized\.onnx/ }))
    await userEvent.click(within(dialog).getByText(t('embedder:options.advanced')))
    await userEvent.type(
      await within(dialog).findByRole('textbox', { name: DOC_PREFIX }),
      'search_document: ',
    )
    await userEvent.click(within(dialog).getByTestId('embedder-options-submit'))
    await waitFor(() =>
      expect(args.onConfirmOptions).toHaveBeenCalledWith({
        ep: 'cpu',
        documentPrefix: 'search_document: ',
        queryPrefix: '',
        graphRepoPath: 'onnx/model_quantized.onnx',
      }),
    )
  },
}

export const Downloading_Initial = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'downloading', bytesReceived: 0, bytesTotal: 25_000_000 },
    'tokenizer.json': { kind: 'waiting' },
    'tokenizer_config.json': { kind: 'waiting' },
  },
})
export const Downloading_MidFlight = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'downloading', bytesReceived: 18_000_000, bytesTotal: 25_000_000 },
    'tokenizer.json': { kind: 'waiting' },
    'tokenizer_config.json': { kind: 'waiting' },
  },
})
export const Downloading_Final = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'done' },
    'tokenizer.json': { kind: 'done' },
    'tokenizer_config.json': { kind: 'downloading', bytesReceived: 2_000, bytesTotal: 3_000 },
  },
})

export const Verifying_AllPending = story({
  kind: 'verifying',
  meta: sampleMeta,
  verifyByFile: {
    'model.onnx': 'pending',
    'tokenizer.json': 'pending',
    'tokenizer_config.json': 'pending',
  },
})
export const Verifying_Partial = story({
  kind: 'verifying',
  meta: sampleMeta,
  verifyByFile: {
    'model.onnx': 'ok',
    'tokenizer.json': 'ok',
    'tokenizer_config.json': 'pending',
  },
})

/** An HF-id verify: the LFS graph matches its published hash; the small files are only hashed. */
export const Verifying_HashedAndMatched: Story = {
  ...story({
    kind: 'verifying',
    meta: hfMeta,
    verifyByFile: {
      'model.onnx': 'ok',
      'config.json': 'hashed',
      'tokenizer.json': 'hashed',
      'tokenizer_config.json': 'pending',
    },
  }),
  play: async () => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:title.verifying', { model: HF_ID }) },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:verifying.ok'))).toBeInTheDocument()
    expect(within(dialog).getAllByText(t('embedder:verifying.hashed'))).toHaveLength(2)
    expect(within(dialog).queryByText(t('embedder:verifying.fail'))).not.toBeInTheDocument()
  },
}

export const Done = story({ kind: 'done', meta: sampleMeta, modelId: 'Xenova/all-MiniLM-L6-v2' })

const failed = (reason: FailReason): Story => story({ kind: 'failed', meta: sampleMeta, reason })

export const Failed_CardFetch = failed({
  kind: 'card-fetch-failed',
  message: 'Network unreachable (no response after 3 retries)',
})
const resolveFailed = (cause: ResolveFailCause, message: string): Story =>
  story({ kind: 'failed', meta: null, reason: { kind: 'resolve-failed', cause, message } })

async function expectRetryableResolveFailure(lead: string): Promise<void> {
  const dialog = await screen.findByRole(
    'dialog',
    { name: t('embedder:failedTitle.resolveFailed') },
    DIALOG_WAIT,
  )
  expect(within(dialog).getByText(lead)).toBeInTheDocument()
  expect(
    within(dialog).getByRole('button', { name: t('embedder:action.retry') }),
  ).toBeInTheDocument()
}

export const Failed_Resolve_NotFound: Story = {
  ...resolveFailed('not-found', ''),
  play: () => expectRetryableResolveFailure(t('embedder:hf.notFound')),
}

export const Failed_Resolve_Gated: Story = {
  ...resolveFailed('gated', ''),
  play: () => expectRetryableResolveFailure(t('embedder:hf.gated')),
}

export const Failed_Resolve_Unreachable: Story = {
  ...resolveFailed('unreachable', 'fetch failed'),
  play: async () => {
    await expectRetryableResolveFailure(t('embedder:hf.unreachable'))
    expect(screen.getByText('fetch failed')).toBeInTheDocument()
  },
}

/** A 429 reads as a wait, not a connection problem, and stays retryable. */
export const Failed_Resolve_RateLimited: Story = {
  ...resolveFailed('rate-limited', 'HTTP 429 Too Many Requests'),
  play: async () => {
    await expectRetryableResolveFailure(t('embedder:hf.rateLimited'))
    expect(screen.getByText('HTTP 429 Too Many Requests')).toBeInTheDocument()
  },
}

/** A 403 or 451: asking again gets the same answer, so Close is the only action. */
export const Failed_Resolve_Refused: Story = {
  ...resolveFailed('refused', 'HTTP 451 Unavailable For Legal Reasons'),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.resolveFailed') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:hf.refused'))).toBeInTheDocument()
    expect(within(dialog).getByText('HTTP 451 Unavailable For Legal Reasons')).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}

async function expectCloseOnly(dialog: HTMLElement, onClose: () => void): Promise<void> {
  const actions = within(dialog).getAllByRole('button')
  expect(actions).toHaveLength(1)
  expect(actions[0]).toHaveAccessibleName(t('embedder:action.close'))
  await userEvent.click(actions[0])
  expect(onClose).toHaveBeenCalledTimes(1)
}

export const Failed_Download = failed({
  kind: 'download-failed',
  path: 'catalog',
  failingFile: 'model.onnx',
  code: 'network',
  detail: 'connection reset by peer',
  filesRemoved: false,
})
/** Canon's copy, naming every missing file; Close only. */
export const Failed_Validation: Story = {
  ...story({
    kind: 'failed',
    meta: null,
    reason: { kind: 'validation-failed', missingFiles: ['model.onnx', 'tokenizer.json'] },
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.validationFailed') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.validationLead'))).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        t('embedder:failure.validationMissing', { files: 'model.onnx, tokenizer.json' }),
      ),
    ).toBeInTheDocument()
    const actions = within(dialog).getAllByRole('button')
    expect(actions).toHaveLength(1)
    expect(actions[0]).toHaveAccessibleName(t('embedder:action.close'))
    await userEvent.click(actions[0])
    expect(args.onClose).toHaveBeenCalledTimes(1)
  },
}
/** An HF id's rejected request blames the model's listing, not the bundled catalog. */
export const Failed_Download_InvalidRequestHf: Story = {
  ...story({
    kind: 'failed',
    meta: hfMeta,
    reason: {
      kind: 'download-failed',
      path: 'hf-id',
      failingFile: 'model.onnx',
      code: 'invalid-request',
      detail: 'Refusing a write outside the model folder',
      filesRemoved: false,
    },
  }),
  play: async () => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.downloadFailed') },
      DIALOG_WAIT,
    )
    expect(
      within(dialog).getByText(t('embedder:failure.downloadHintInvalidRequestHf')),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByText(t('embedder:failure.downloadHint.invalid-request')),
    ).not.toBeInTheDocument()
  },
}

/** Terminal: retrying the same bytes wouldn't help, so Close is the only action. */
export const Failed_HashMismatch: Story = {
  ...failed({
    kind: 'hash-mismatch',
    path: 'catalog',
    failingFile: 'tokenizer.json',
    filesRemoved: true,
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.hashMismatch') },
      DIALOG_WAIT,
    )
    expect(
      within(dialog).getByText(t('embedder:failure.hashMismatchLead', { file: 'tokenizer.json' })),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(t('embedder:failure.hashMismatchHint'))).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}

/** An HF id's mismatch names a change on Hugging Face, not the bundled catalog. */
export const Failed_HashMismatch_HfId: Story = {
  ...story({
    kind: 'failed',
    meta: hfMeta,
    reason: { kind: 'hash-mismatch', path: 'hf-id', failingFile: 'model.onnx', filesRemoved: true },
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.hashMismatch') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.hashMismatchHintHf'))).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}
const SMOKE_ERROR = 'NNAPI: unsupported operator'

async function expectSmokeTestCopy(lead: string, hint: string): Promise<void> {
  const dialog = await screen.findByRole(
    'dialog',
    { name: t('embedder:failedTitle.smokeTestFailed') },
    DIALOG_WAIT,
  )
  expect(within(dialog).getByText(lead)).toBeInTheDocument()
  expect(within(dialog).getByText(hint)).toBeInTheDocument()
  expect(within(dialog).getByText(SMOKE_ERROR)).toBeInTheDocument()
}

/** A curated install picks no EP: the plain lead, whatever the platform offers. */
export const Failed_SmokeTest: Story = {
  ...failed({
    kind: 'smoke-test-failed',
    ep: 'nnapi',
    epPicked: false,
    message: SMOKE_ERROR,
    filesRemoved: true,
  }),
  play: () =>
    expectSmokeTestCopy(t('embedder:failure.smokeTestLead'), t('embedder:failure.smokeTestHint')),
}
/** An HF-id install under a picked EP, with others on offer: names it and suggests another. */
export const Failed_SmokeTest_PickedEp: Story = {
  ...failed({
    kind: 'smoke-test-failed',
    ep: 'nnapi',
    epPicked: true,
    message: SMOKE_ERROR,
    filesRemoved: true,
  }),
  play: () =>
    expectSmokeTestCopy(
      t('embedder:failure.smokeTestLeadEp', { ep: t('embedder:executionProvider.option.nnapi') }),
      t('embedder:failure.smokeTestHintOtherEp'),
    ),
}
/** An HF-id install where the platform offers one EP: nothing else to pick. */
export const Failed_SmokeTest_OneEp: Story = {
  ...story(
    {
      kind: 'failed',
      meta: hfMeta,
      reason: {
        kind: 'smoke-test-failed',
        ep: 'cpu',
        epPicked: true,
        message: SMOKE_ERROR,
        filesRemoved: true,
      },
    },
    { executionProviders: ['cpu'] },
  ),
  play: () =>
    expectSmokeTestCopy(t('embedder:failure.smokeTestLead'), t('embedder:failure.smokeTestHint')),
}
/** The device ran the model, so the copy names both dimensions and blames the catalog; Close only. */
export const Failed_DimMismatch: Story = {
  ...failed({ kind: 'dim-mismatch', dim: 512, expected: 384, filesRemoved: true }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.dimMismatch') },
      DIALOG_WAIT,
    )
    expect(
      within(dialog).getByText(t('embedder:failure.dimMismatchLead', { dim: 512, expected: 384 })),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(t('embedder:failure.dimMismatchHint'))).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}

/** An HF id's runtime.json write failed: its own copy and the error's detail; Close only. */
export const Failed_RuntimeWrite: Story = {
  ...story({
    kind: 'failed',
    meta: hfMeta,
    reason: {
      kind: 'runtime-write-failed',
      message: 'EACCES: permission denied',
      filesRemoved: true,
    },
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.runtimeWriteFailed') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.runtimeWriteLead'))).toBeInTheDocument()
    expect(within(dialog).getByText(t('embedder:failure.runtimeWriteHint'))).toBeInTheDocument()
    expect(within(dialog).getByText('EACCES: permission denied')).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}

/** Terminal: the hint offers no retry; Close only. */
export const Failed_Persist: Story = {
  ...failed({
    kind: 'persist-failed',
    message: 'ENOSPC: no space left on device',
    filesRemoved: true,
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.persistFailed') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.persistHint'))).toBeInTheDocument()
    expect(within(dialog).queryByText(/try again/i)).not.toBeInTheDocument()
    expect(within(dialog).getByText('ENOSPC: no space left on device')).toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}

/** A commit whose cleanup kept its files says so, instead of that they were removed. */
export const Failed_Persist_Kept: Story = {
  ...failed({
    kind: 'persist-failed',
    message: 'EACCES: permission denied',
    filesRemoved: false,
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.persistFailed') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.persistHintKept'))).toBeInTheDocument()
    expect(within(dialog).queryByText(t('embedder:failure.persistHint'))).not.toBeInTheDocument()
    await expectCloseOnly(dialog, args.onClose)
  },
}
const CATALOG_ENTRY = EMBEDDER_CATALOG.models[0]

/** An HF id naming a catalog entry routes to the curated dialog. */
export const Failed_Collision_Catalog: Story = {
  ...story({
    kind: 'failed',
    meta: null,
    reason: {
      kind: 'collision',
      modelId: CATALOG_ENTRY.id,
      collision: { kind: 'catalog', entry: CATALOG_ENTRY },
    },
  }),
  play: async ({ args }) => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.collisionCatalog') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:hf.inCatalog'))).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: t('embedder:hf.useCurated') }))
    expect(args.onUseCurated).toHaveBeenCalledWith(CATALOG_ENTRY.id)
  },
}

/** An HF id naming an install (damaged or under removal included): remove it first. */
export const Failed_Collision_Installed: Story = {
  ...story({
    kind: 'failed',
    meta: null,
    reason: { kind: 'collision', modelId: HF_ID, collision: { kind: 'installed' } },
  }),
  play: async () => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.collisionInstalled') },
      DIALOG_WAIT,
    )
    expect(
      within(dialog).getByText(t('embedder:hf.alreadyInstalled', { model: HF_ID })),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: t('embedder:action.close') }),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: t('embedder:hf.useCurated') }),
    ).not.toBeInTheDocument()
  },
}

/** A hold refused under the removal mark: the message, `Close`, and no Retry. */
export const Failed_EmbedderError: Story = {
  ...story({
    kind: 'failed',
    meta: hfMeta,
    reason: {
      kind: 'embedder-error',
      message: `Can't use ${HF_ID}: a remove of this model is under way.`,
    },
  }),
  play: async () => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:failedTitle.embedderError') },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:failure.embedderErrorLead'))).toBeInTheDocument()
    expect(
      within(dialog).getByText(`Can't use ${HF_ID}: a remove of this model is under way.`),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: t('embedder:action.close') }),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: t('embedder:action.retry') }),
    ).not.toBeInTheDocument()
  },
}

// A runtime's error text has no ceiling; the footer stays put and the text scrolls.
export const Failed_LongDetailSmallPhone: Story = {
  ...failed({
    kind: 'card-fetch-failed',
    message: 'at fetchCard (model-card.ts): socket closed before the response. '.repeat(30),
  }),
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    await expect({ width: window.innerWidth, height: window.innerHeight }).toEqual(SMALL_PHONE)
    await expectFooterInPanel([t('embedder:action.cancel'), t('embedder:action.retry')])
  },
}

export const HfInput_KeyboardUp: Story = keyboardUpStory(
  story({ kind: 'hf-input' }),
  [t('embedder:action.cancel'), t('embedder:action.continue')],
  () => screen.findByRole('textbox', { name: t('embedder:hf.inputLabel') }, DIALOG_WAIT),
)

export const EpPicker_KeyboardUp: Story = keyboardUpStory(
  story({
    kind: 'ep-picker',
    // A real id's length: its title runs to three lines here.
    meta: { ...hfMeta, displayName: 'onnx-community/embeddinggemma-300m-ONNX' },
    hf: hfSeed(HF_GRAPHS),
    license: HF_ACCEPTED,
  }),
  [t('embedder:action.cancel'), t('embedder:options.continue')],
  async () => {
    await userEvent.click(await screen.findByText(t('embedder:options.advanced'), {}, DIALOG_WAIT))
    return screen.findByRole('textbox', { name: DOC_PREFIX }, DIALOG_WAIT)
  },
)

const IMPORT_ID = 'my-org/my-finetune'
const importSubmit = () => screen.getByTestId('embedder-import-submit')
const importIdField = () => screen.getByTestId('embedder-import-model-id')

async function importDialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: t('embedder:title.import') }, DIALOG_WAIT)
}

const importConfirm = (
  bundle: ImportBundle,
  over: Partial<EmbedderDownloadDialogViewProps> = {},
): Story => story({ kind: 'import-confirm', bundle, values: emptyImport, failure: null }, over)

/** Every picked file with its size; no id yet, so `Import` is disabled. */
export const ImportConfirm_EmptyId: Story = {
  ...importConfirm(sampleBundle),
  play: async () => {
    const dialog = await importDialog()
    expect(within(dialog).getByText(t('embedder:import.attestation'))).toBeInTheDocument()
    for (const file of sampleBundle.files) {
      expect(
        within(dialog).getByText(
          t('embedder:import.fileRow', { name: file.name, size: SAMPLE_FILE_SIZES[file.name] }),
        ),
      ).toBeInTheDocument()
    }
    expect(importSubmit()).toHaveAttribute('aria-disabled', 'true')
    expect(within(dialog).queryByText(t('embedder:import.invalidId'))).not.toBeInTheDocument()
  },
}

export const ImportConfirm_KeyboardUp: Story = keyboardUpStory(
  importConfirm(sampleBundle),
  [t('embedder:action.cancel'), t('embedder:action.import')],
  () => screen.findByTestId('embedder-import-model-id', {}, DIALOG_WAIT),
)

/** An id breaking the rule is refused as typed. */
export const ImportConfirm_InvalidId: Story = {
  ...importConfirm(sampleBundle),
  play: async () => {
    await importDialog()
    await userEvent.type(importIdField(), 'my org/model')
    expect(await screen.findByText(t('embedder:import.invalidId'))).toBeInTheDocument()
    expect(importSubmit()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** An installed id and a catalog id are each refused with their own copy. */
export const ImportConfirm_CollidingId: Story = {
  ...importConfirm(sampleBundle, {
    findCollision: (id) => {
      if (id === 'my-org/taken') return { kind: 'installed' }
      if (id === CATALOG_ENTRY.id) return { kind: 'catalog', entry: CATALOG_ENTRY }
      return null
    },
  }),
  play: async () => {
    await importDialog()
    await userEvent.type(importIdField(), 'my-org/taken')
    expect(await screen.findByText(t('embedder:import.alreadyInstalled'))).toBeInTheDocument()
    expect(importSubmit()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.clear(importIdField())
    await userEvent.type(importIdField(), CATALOG_ENTRY.id)
    expect(await screen.findByText(t('embedder:import.inCatalog'))).toBeInTheDocument()
    expect(importSubmit()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** A set missing a core file names it, and `Import` stays disabled with a valid id. */
export const ImportConfirm_IncompleteSet: Story = {
  ...importConfirm({
    handle: 'pick-2',
    files: sampleBundle.files.filter((file) => file.name !== 'tokenizer.json'),
  }),
  play: async () => {
    const dialog = await importDialog()
    expect(within(dialog).getByText(t('embedder:import.incompleteSet'))).toBeInTheDocument()
    expect(
      within(dialog).getByText(t('embedder:import.setMissing', { files: 'tokenizer.json' })),
    ).toBeInTheDocument()
    await userEvent.type(importIdField(), IMPORT_ID)
    await waitFor(() => expect(importIdField()).toHaveValue(IMPORT_ID))
    expect(importSubmit()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** A valid, free id and a complete set enable `Import`, which hands over the id and options. */
export const ImportConfirm_ValidSet: Story = {
  ...importConfirm(sampleBundle),
  play: async ({ args }) => {
    await importDialog()
    await userEvent.type(importIdField(), IMPORT_ID)
    await waitFor(() => expect(importSubmit()).not.toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(
      screen.getByRole('button', { name: t('embedder:executionProvider.label') }),
    )
    await userEvent.click(
      await screen.findByRole('option', { name: t('embedder:executionProvider.option.xnnpack') }),
    )
    await userEvent.click(importSubmit())
    await waitFor(() =>
      expect(args.onConfirmImport).toHaveBeenCalledWith({
        modelId: IMPORT_ID,
        options: { ep: 'xnnpack', documentPrefix: '', queryPrefix: '' },
      }),
    )
  },
}

/** Back from a failed smoke test: the failure, the picks and the last values are all there. */
export const ImportConfirm_AfterSmokeFailure: Story = {
  ...story({
    kind: 'import-confirm',
    bundle: sampleBundle,
    values: {
      modelId: IMPORT_ID,
      options: { ...emptyImport.options, ep: 'xnnpack', documentPrefix: 'search_document: ' },
    },
    failure: {
      kind: 'smoke-test-failed',
      ep: 'xnnpack',
      message: 'XNNPACK: unsupported operator',
      filesRemoved: true,
    },
  }),
  play: async () => {
    const dialog = await importDialog()
    expect(
      within(dialog).getByText(
        t('embedder:import.smokeFailed', { ep: t('embedder:executionProvider.option.xnnpack') }),
      ),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('XNNPACK: unsupported operator')).toBeInTheDocument()
    for (const file of sampleBundle.files) {
      expect(
        within(dialog).getByText(
          t('embedder:import.fileRow', { name: file.name, size: SAMPLE_FILE_SIZES[file.name] }),
        ),
      ).toBeInTheDocument()
    }
    expect(importIdField()).toHaveValue(IMPORT_ID)
    expect(
      within(dialog).getByRole('button', { name: t('embedder:executionProvider.label') }),
    ).toHaveTextContent(t('embedder:executionProvider.option.xnnpack'))
    await userEvent.click(within(dialog).getByText(t('embedder:options.advanced')))
    expect(await within(dialog).findByRole('textbox', { name: DOC_PREFIX })).toHaveValue(
      'search_document: ',
    )
    expect(importSubmit()).not.toHaveAttribute('aria-disabled', 'true')
  },
}

export const Importing_Copying: Story = {
  ...story({
    kind: 'importing',
    bundle: sampleBundle,
    values: { ...emptyImport, modelId: IMPORT_ID },
    phase: 'copying',
  }),
  play: async () => {
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:title.importing', { model: IMPORT_ID }) },
      DIALOG_WAIT,
    )
    expect(within(dialog).getByText(t('embedder:import.copying'))).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: t('embedder:action.cancel') }),
    ).toBeInTheDocument()
  },
}

export const Importing_Testing: Story = {
  ...story({
    kind: 'importing',
    bundle: sampleBundle,
    values: { modelId: IMPORT_ID, options: { ...emptyImport.options, ep: 'nnapi' } },
    phase: 'testing',
  }),
  play: async () => {
    expect(
      await screen.findByText(
        t('embedder:import.testing', { ep: t('embedder:executionProvider.option.nnapi') }),
        undefined,
        DIALOG_WAIT,
      ),
    ).toBeInTheDocument()
  },
}

// ThemeMatrix routes each row's modal through a per-row PortalHost
// named after the theme id. The Dialog primitive normally portals
// to the app's default host (one global root, one theme via the
// Storybook toolbar). Per-row hosts keep each modal inside its
// themed wrapper so every theme paints simultaneously.
export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-6">
      {themes.map((theme) => {
        const hostName = `embedder-download-theme-${theme.id}`
        return (
          <View
            key={theme.id}
            // @ts-expect-error — dataSet is RN-Web only.
            dataSet={{ theme: theme.id }}
            className="rounded-md bg-bg-base p-4"
            style={{ width: 600, minHeight: 480 }}
          >
            <Text variant="muted" size="sm" className="mb-2">
              {theme.name}
            </Text>
            <EmbedderDownloadDialogView
              open
              portalHost={hostName}
              state={{
                kind: 'license',
                meta: sampleMeta,
                licenseText: APACHE_2,
                licenseName: 'Apache 2.0',
                licenseKind: 'license',
                variant: 'catalog',
              }}
              executionProviders={THREE_EPS}
              findCollision={() => null}
              {...handlers()}
            />
            <PortalHost name={hostName} />
          </View>
        )
      })}
    </View>
  ),
}
