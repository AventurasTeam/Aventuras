import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Accordion } from '@/components/ui/accordion'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProviderEmbeddingDimResult } from '@/lib/actions'
import type { TestProviderResult } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { relativeTimeLabel, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { batchLimitDraftOf } from './batch-limit-draft'
import type { ModelListHandlers } from './model-section'
import {
  ProviderCard,
  type ProviderCardProps,
  type ProviderCardRefreshOutcome,
} from './provider-card'
import { draftFromProvider, type ProviderCardDraft } from './provider-card-draft'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

const NOW = Date.UTC(2026, 11, 6, 12)
const HOUR = 60 * 60 * 1000
const DOTS = '•'.repeat(8)

const ANTHROPIC: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-api03-0000000000a3f',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'claude-sonnet-4-7', listed: true },
    { id: 'claude-haiku-4-5', listed: true },
  ],
  cachedAt: NOW - 2 * HOUR,
}

const KEYLESS_ANTHROPIC: ProviderInstance = { ...ANTHROPIC, id: 'prov_keyless', apiKey: '' }

const OLLAMA: ProviderInstance = {
  id: 'prov_ollama',
  type: 'openai-compatible',
  displayName: 'Ollama (local)',
  apiKey: '',
  endpoint: 'http://localhost:11434/v1',
  favoriteModelIds: [],
}

const NIM: ProviderInstance = {
  id: 'prov_nim',
  type: 'nvidia-nim',
  displayName: 'NVIDIA NIM',
  apiKey: 'nvapi-00000000000000xyz',
  favoriteModelIds: [],
}

// A dimension probe's entry: no `listed`, no `cachedAt`, so no fetched list (C10).
const PROBED: ProviderInstance = {
  ...OLLAMA,
  id: 'prov_probed',
  displayName: 'Embeddings box',
  cachedModels: [{ id: 'nomic-embed-text', capabilities: { embedding: true, embeddingDim: 768 } }],
}

// A custom embedding id with no cached dimension, so its editor offers `Probe now`.
const EMBEDDER: ProviderInstance = {
  ...OLLAMA,
  id: 'prov_embedder',
  displayName: 'Embedder box',
  customModelIds: ['nomic-embed-text'],
  capabilityOverrides: { 'nomic-embed-text': { embedding: true } },
}

const MODEL_HANDLERS: ModelListHandlers = {
  toggleFavorite: fn(async () => {}),
  changeCapability: fn(async () => {}),
  saveWindow: fn(async () => 'ok' as const),
  windowSecondary: fn(async () => 'ok' as const),
  addCustomId: fn(async () => true),
  removeCustomId: fn(async () => {}),
  probeEmbeddingDim: fn(
    async (): Promise<ProviderEmbeddingDimResult> => ({ ok: true, dim: 768, ms: 4 }),
  ),
  writeMatryoshka: fn(async () => 'ok' as const),
  writeInputWindow: fn(async () => 'ok' as const),
}

// A fetched list and a custom id, so a wipe leaves one row of three.
const WIPEABLE: ProviderInstance = {
  ...OLLAMA,
  id: 'prov_wipeable',
  displayName: 'Llama box',
  cachedModels: [
    { id: 'qwen2.5:32b', listed: true },
    { id: 'llama3.1:8b', listed: true },
  ],
  cachedAt: NOW - HOUR,
  customModelIds: ['my-finetune'],
}

const FIELD = {
  name: t('settings:providers.draft.fields.displayName'),
  endpoint: t('settings:providers.draft.fields.endpoint'),
  headers: t('settings:providers.draft.fields.customHeaders'),
}
const KEY = {
  edit: t('settings:providers.card.key.edit'),
  add: t('settings:providers.card.key.add'),
  remove: t('settings:providers.card.key.remove'),
  undo: t('settings:providers.card.key.undo'),
  input: t('settings:providers.card.key.inputLabel'),
  emptyOptional: t('settings:providers.card.key.emptyOptional'),
  notSet: t('settings:providers.card.key.notSet'),
}
const TEST = {
  button: t('settings:providers.card.test.button'),
  running: t('settings:providers.card.test.running'),
  ok: t('settings:providers.card.test.ok'),
  failed: t('settings:providers.card.test.failed'),
}
const REFRESH = {
  label: t('settings:providers.card.refresh.label'),
  running: t('settings:providers.card.refresh.running'),
  saveFirst: t('settings:providers.card.refresh.saveFirst'),
}
const MENU = {
  rename: t('settings:providers.card.menu.rename'),
  setDefault: t('settings:providers.card.menu.setDefault'),
  clearModelCache: t('settings:providers.card.menu.clearModelCache'),
}
const ENDPOINT_OVERRIDE = t('settings:providers.card.endpoint.override')
const FAULT = {
  blankName: t('settings:providers.draft.faults.blankName'),
  unsendableKey: t('settings:providers.draft.faults.unsendableKey'),
  endpointRequired: t('settings:providers.draft.faults.endpointRequired'),
  endpointNotUrl: t('settings:providers.draft.faults.endpointNotUrl'),
  headersJson: t('settings:providers.draft.faults.headers.invalidJson'),
  droppedCookie: t('settings:providers.draft.faults.headers.droppedName', { name: 'Cookie' }),
}
const MATRYOSHKA = {
  probeNow: t('settings:providers.matryoshka.probeNow'),
  saveFirst: t('settings:providers.matryoshka.saveFirst'),
  title: (model: string) => t('settings:providers.matryoshka.title', { model }),
}
const BATCH = {
  heading: t('settings:providers.batchLimit.heading'),
  label: t('settings:providers.batchLimit.label'),
  help: t('settings:providers.batchLimit.help'),
}
const NOT_POSITIVE = 'The embedding batch limit must be at least 1 token.'

function headerLabel(provider: ProviderInstance): string {
  return t('settings:providers.card.headerLabel', {
    name: provider.displayName,
    type: t(`settings:providers.types.${provider.type}`),
  })
}

function menuLabel(provider: ProviderInstance): string {
  return t('settings:providers.card.menu.label', { name: provider.displayName })
}

const APPLY_STORED_CHANGE = 'Apply stored change'

type HarnessProps = Pick<
  ProviderCardProps,
  | 'provider'
  | 'isDefault'
  | 'onSetDefault'
  | 'onClearModelCache'
  | 'onRemove'
  | 'onRefresh'
  | 'onTest'
  | 'modelHandlers'
> & {
  initialDraft?: Partial<ProviderCardDraft>
  initialExpanded?: boolean
  /** `narrow` keeps FormRow's first-frame guess and its measurement agreeing below desktop. */
  frame?: 'wide' | 'narrow'
  withUnmount?: boolean
  /** A write landing in the store (a Save, a menu write), applied by an `Apply stored change` press. */
  storedChange?: Partial<ProviderInstance>
  /** The press also resets the draft from the new stored values, as a Save does. */
  storedChangeResetsDraft?: boolean
}

/** Holds the draft, the open cards and the rename request, as the Providers panel does. */
function CardHarness({
  provider: initialProvider,
  storedChange,
  storedChangeResetsDraft = false,
  initialDraft,
  initialExpanded = true,
  frame = 'wide',
  withUnmount = false,
  ...props
}: HarnessProps) {
  const [provider, setProvider] = useState(initialProvider)
  const [draft, setDraft] = useState<ProviderCardDraft>(() => ({
    ...draftFromProvider(provider),
    ...initialDraft,
  }))
  const [open, setOpen] = useState<string[]>(initialExpanded ? [provider.id] : [])
  const [focusNameRequest, setFocusNameRequest] = useState(0)
  const [mounted, setMounted] = useState(true)
  const [batchLimitDraft, setBatchLimitDraft] = useState(() => batchLimitDraftOf(initialProvider))
  return (
    <View className={cn('gap-3', frame === 'wide' ? 'w-[720px]' : 'w-full max-w-[600px]')}>
      <TierMark />
      {withUnmount ? (
        <Pressable
          accessibilityRole="button"
          aria-label="Unmount card"
          onPress={() => setMounted(false)}
        >
          <Text>Unmount card</Text>
        </Pressable>
      ) : null}
      {storedChange !== undefined ? (
        <Pressable
          accessibilityRole="button"
          aria-label={APPLY_STORED_CHANGE}
          onPress={() => {
            const next = { ...provider, ...storedChange }
            setProvider(next)
            if (storedChangeResetsDraft) setDraft(draftFromProvider(next))
          }}
        >
          <Text>{APPLY_STORED_CHANGE}</Text>
        </Pressable>
      ) : null}
      {mounted ? (
        <Accordion type="multiple" value={open} onValueChange={setOpen}>
          <ProviderCard
            {...props}
            provider={provider}
            draft={draft}
            onDraftChange={(change) => setDraft((current) => ({ ...current, ...change }))}
            batchLimitDraft={batchLimitDraft}
            onBatchLimitDraftChange={setBatchLimitDraft}
            focusNameRequest={focusNameRequest}
            onRename={() => {
              setOpen((ids) => (ids.includes(provider.id) ? ids : [...ids, provider.id]))
              setFocusNameRequest((request) => request + 1)
            }}
            now={() => NOW}
          />
        </Accordion>
      ) : null}
    </View>
  )
}

const meta: Meta<typeof CardHarness> = {
  title: 'Compounds/AppSettings/ProviderCard',
  component: CardHarness,
  parameters: { layout: 'padded' },
  args: {
    provider: ANTHROPIC,
    isDefault: true,
    onSetDefault: fn(),
    onClearModelCache: fn(),
    onRemove: fn(),
    onRefresh: fn(async (): Promise<ProviderCardRefreshOutcome> => ({ ok: true, count: 2 })),
    onTest: fn(async (): Promise<TestProviderResult> => ({ ok: true })),
    modelHandlers: MODEL_HANDLERS,
  },
}
export default meta
type Story = StoryObj<typeof CardHarness>

const card = (provider: ProviderInstance = ANTHROPIC) =>
  screen.getByTestId(`provider-card-${provider.id}`)
const inCard = (provider: ProviderInstance = ANTHROPIC) => within(card(provider))

async function press(name: string, provider: ProviderInstance = ANTHROPIC): Promise<void> {
  await userEvent.click(inCard(provider).getByRole('button', { name }))
}

async function openMenu(provider: ProviderInstance = ANTHROPIC): Promise<void> {
  await userEvent.click(inCard(provider).getByRole('button', { name: menuLabel(provider) }))
}

// Edit re-keys the hidden input: wait for the fresh one to show before typing into it.
async function visibleKeyInput(provider: ProviderInstance = ANTHROPIC): Promise<HTMLElement> {
  await waitFor(() => expect(inCard(provider).getByLabelText(KEY.input)).toBeVisible(), WAIT)
  return inCard(provider).getByLabelText(KEY.input)
}

// Always mounted: an empty region is how the card shows no refresh line.
const refreshRegion = (provider: ProviderInstance = ANTHROPIC) =>
  inCard(provider).getByRole('alert')

function testCall(
  onTest: ProviderCardProps['onTest'],
  index = 0,
): Parameters<ProviderCardProps['onTest']> {
  return mocked(onTest).mock.calls[index]!
}

// Settles only on abort, rejecting with the signal's reason as `testProvider` does.
const held = (_value: ProviderInstance, signal: AbortSignal): Promise<TestProviderResult> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })

// A spy from an earlier story may still be in place: count from here.
function spyOnErrors() {
  const errors = spyOn(logger, 'error')
  errors.mockClear()
  return errors
}

// The card attached its handlers first, so they have run once this sees the run reject.
async function expectQuietAbort(
  onTest: ProviderCardProps['onTest'],
  index: number,
  errors: ReturnType<typeof spyOnErrors>,
): Promise<void> {
  await expect(mocked(onTest).mock.results[index]!.value).rejects.toHaveProperty(
    'name',
    'AbortError',
  )
  await expect(errors).not.toHaveBeenCalledWith(
    'action_layer.app_settings_test_failed',
    expect.anything(),
  )
}

// Long enough for a state set by a settled run to paint, were the card to set one.
const settle = () => new Promise((resolve) => setTimeout(resolve, 100))

// ── Layout: collapsed, expanded, per type ──────────────────────────────────

export const NativeCollapsed: Story = {
  args: { initialExpanded: false },
  play: async () => {
    const header = inCard().getByRole('button', { name: headerLabel(ANTHROPIC) })
    await expect(header).toBeVisible()
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    const badge = inCard().getByText(t('settings:providers.card.defaultBadge'))
    await expect(badge).toBeVisible()
    // default-light's --fg-secondary.
    await expect(getComputedStyle(badge).color).toBe('rgb(82, 82, 82)')
    await expect(inCard().queryByRole('textbox', { name: FIELD.name })).not.toBeInTheDocument()
    await userEvent.click(header)
    await expect(await inCard().findByRole('textbox', { name: FIELD.name }, WAIT)).toHaveValue(
      'Anthropic',
    )
    await expect(header).toHaveAttribute('aria-expanded', 'true')
  },
}

export const NativeExpanded: Story = {
  play: async () => {
    const c = inCard()
    await expect(c.getByRole('textbox', { name: FIELD.name })).toHaveValue('Anthropic')
    await expect(c.getByText(`${DOTS}a3f`)).toBeVisible()
    await expect(card()).not.toHaveTextContent(ANTHROPIC.apiKey)
    for (const name of [KEY.edit, KEY.remove, TEST.button]) {
      await expect(c.getByRole('button', { name })).toBeVisible()
    }
    await expect(c.getByRole('button', { name: ENDPOINT_OVERRIDE })).toBeVisible()
    await expect(c.queryByRole('textbox', { name: FIELD.endpoint })).not.toBeInTheDocument()
    await expect(
      c.getByText(
        t('settings:providers.card.models.cached', {
          count: 2,
          when: relativeTimeLabel(NOW - 2 * HOUR, NOW),
        }),
      ),
    ).toBeVisible()
  },
}

export const CompatibleCollapsed: Story = {
  args: { provider: OLLAMA, isDefault: false, initialExpanded: false },
  play: async () => {
    await expect(inCard(OLLAMA).getByRole('button', { name: headerLabel(OLLAMA) })).toBeVisible()
    await expect(
      inCard(OLLAMA).queryByText(t('settings:providers.card.defaultBadge')),
    ).not.toBeInTheDocument()
  },
}

export const CompatibleExpanded: Story = {
  args: { provider: OLLAMA, isDefault: false },
  play: async () => {
    const c = inCard(OLLAMA)
    await expect(c.getByText(t('settings:providers.card.compatibleNote'))).toBeVisible()
    await expect(c.getByRole('textbox', { name: FIELD.endpoint })).toHaveValue(
      'http://localhost:11434/v1',
    )
    await expect(c.getByText(KEY.emptyOptional)).toBeVisible()
    await expect(c.getByRole('button', { name: KEY.add })).toBeVisible()
    await expect(c.queryByRole('button', { name: KEY.remove })).not.toBeInTheDocument()
    await expect(c.queryByRole('button', { name: ENDPOINT_OVERRIDE })).not.toBeInTheDocument()
    await expect(c.getByText(t('settings:providers.card.models.notFetched'))).toBeVisible()
  },
}

export const NimHasACollapsedEndpointOverride: Story = {
  args: { provider: NIM, isDefault: false },
  play: async () => {
    const c = inCard(NIM)
    await expect(c.queryByRole('textbox', { name: FIELD.endpoint })).not.toBeInTheDocument()
    const override = c.getByRole('button', { name: ENDPOINT_OVERRIDE })
    await expect(override).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(override)
    const field = await c.findByRole('textbox', { name: FIELD.endpoint }, WAIT)
    await expect(override).toHaveAttribute('aria-expanded', 'true')
    await expect(field).toHaveAttribute(
      'placeholder',
      t('settings:providers.card.endpoint.overridePlaceholder'),
    )
    await expect(c.getByText(t('settings:providers.card.endpoint.overrideNote'))).toBeVisible()
  },
}

export const NativeEmptyKeyReadsNotSet: Story = {
  args: { provider: KEYLESS_ANTHROPIC },
  play: async () => {
    const c = inCard(KEYLESS_ANTHROPIC)
    await expect(c.getByText(KEY.notSet)).toBeVisible()
    await expect(c.getByRole('button', { name: KEY.add })).toBeVisible()
    await expect(c.queryByRole('button', { name: KEY.remove })).not.toBeInTheDocument()
  },
}

// ── The key field ──────────────────────────────────────────────────────────

export const AddKeyOpensAnEmptyFocusedInput: Story = {
  args: { provider: OLLAMA, isDefault: false },
  play: async () => {
    await press(KEY.add, OLLAMA)
    const input = await visibleKeyInput(OLLAMA)
    await waitFor(() => expect(inCard(OLLAMA).getByLabelText(KEY.input)).toHaveFocus(), WAIT)
    await expect(input).toHaveValue('')
    await userEvent.type(input, 'sk-local-key')
    await expect(inCard(OLLAMA).getByLabelText(KEY.input)).toHaveValue('sk-local-key')
    await press(KEY.undo, OLLAMA)
    await waitFor(() => expect(inCard(OLLAMA).getByLabelText(KEY.input)).not.toBeVisible(), WAIT)
    await expect(inCard(OLLAMA).getByText(KEY.emptyOptional)).toBeVisible()
  },
}

export const EditReplacesAndRemoveEmpties: Story = {
  play: async () => {
    await press(KEY.edit)
    await expect(await visibleKeyInput()).toHaveValue('')
    await expect(inCard().queryByText(`${DOTS}a3f`)).not.toBeInTheDocument()
    await press(KEY.undo)
    await expect(await inCard().findByText(`${DOTS}a3f`, {}, WAIT)).toBeVisible()
    await press(KEY.remove)
    await expect(await inCard().findByText(KEY.notSet, {}, WAIT)).toBeVisible()
    await expect(inCard().getByRole('button', { name: KEY.add })).toBeVisible()
    await press(KEY.undo)
    await expect(await inCard().findByText(`${DOTS}a3f`, {}, WAIT)).toBeVisible()
  },
}

/** Add after Remove starts from no key: an empty field keeps the key removed, even once typed in. */
export const AddAfterRemoveKeepsTheKeyRemoved: Story = {
  play: async ({ args }) => {
    await press(KEY.remove)
    await press(KEY.add)
    const input = await visibleKeyInput()
    await expect(input).toHaveValue('')
    await press(TEST.button)
    await waitFor(() => expect(args.onTest).toHaveBeenCalledTimes(1), WAIT)
    await expect(testCall(args.onTest, 0)[0].apiKey).toBe('')

    await userEvent.type(input, 'x')
    await userEvent.clear(input)
    await press(TEST.button)
    await waitFor(() => expect(args.onTest).toHaveBeenCalledTimes(2), WAIT)
    await expect(testCall(args.onTest, 1)[0].apiKey).toBe('')

    await press(KEY.undo)
    await press(KEY.edit)
    await visibleKeyInput()
    await press(TEST.button)
    await waitFor(() => expect(args.onTest).toHaveBeenCalledTimes(3), WAIT)
    await expect(testCall(args.onTest, 2)[0].apiKey).toBe(ANTHROPIC.apiKey)
  },
}

// The pressed control unmounts: focus goes to the one now in its place, not to the page.
function keyActionHandsFocusOn(
  initialKey: ProviderCardDraft['key'],
  pressed: string,
  focused: string,
): Story {
  return {
    args: { initialDraft: { key: initialKey } },
    play: async () => {
      inCard().getByRole('button', { name: pressed }).focus()
      await userEvent.keyboard('{Enter}')
      await waitFor(
        () => expect(inCard().getByRole('button', { name: focused })).toHaveFocus(),
        WAIT,
      )
    },
  }
}

export const RemoveHandsFocusToUndo = keyActionHandsFocusOn(
  { mode: 'stored' },
  KEY.remove,
  KEY.undo,
)
export const UndoARemovalHandsFocusToRemove = keyActionHandsFocusOn(
  { mode: 'removed' },
  KEY.undo,
  KEY.remove,
)
export const UndoAnEditHandsFocusToEdit = keyActionHandsFocusOn(
  { mode: 'replaced', value: 'sk-ant-new-0000000001' },
  KEY.undo,
  KEY.edit,
)

export const DirtyCard: Story = {
  args: {
    initialDraft: {
      displayName: 'Anthropic (work)',
      key: { mode: 'replaced', value: 'sk-ant-new-0000000001' },
    },
  },
  play: async () => {
    const c = inCard()
    await expect(c.getByRole('textbox', { name: FIELD.name })).toHaveValue('Anthropic (work)')
    await expect(c.getByLabelText(KEY.input)).toBeVisible()
    await expect(c.getByLabelText(KEY.input)).toHaveValue('sk-ant-new-0000000001')
    await expect(c.getByRole('button', { name: KEY.undo })).toBeVisible()
    await expect(c.queryByText(`${DOTS}a3f`)).not.toBeInTheDocument()
  },
}

export const DraftSurvivesCollapse: Story = {
  play: async () => {
    const header = inCard().getByRole('button', { name: headerLabel(ANTHROPIC) })
    await userEvent.type(inCard().getByRole('textbox', { name: FIELD.name }), ' (work)')
    await userEvent.click(header)
    await waitFor(
      () => expect(inCard().queryByRole('textbox', { name: FIELD.name })).not.toBeInTheDocument(),
      WAIT,
    )
    await userEvent.click(header)
    await expect(await inCard().findByRole('textbox', { name: FIELD.name }, WAIT)).toHaveValue(
      'Anthropic (work)',
    )
  },
}

// ── Test ───────────────────────────────────────────────────────────────────

function testResultStory(result: TestProviderResult, line: string): Story {
  return {
    args: { onTest: fn(async () => result) },
    play: async ({ args }) => {
      await press(TEST.button)
      await expect(await inCard().findByText(line, {}, WAIT)).toBeVisible()
      const [value, signal] = testCall(args.onTest)
      await expect(value).toEqual(ANTHROPIC)
      await expect(signal).toBeInstanceOf(AbortSignal)
    },
  }
}

let announcedResult = Promise.withResolvers<TestProviderResult>()

/** Focus stays on Test, so its progress and result reach a screen reader through a live region. */
export const TestAnnouncesItsResult: Story = {
  beforeEach: () => {
    announcedResult = Promise.withResolvers<TestProviderResult>()
  },
  args: { onTest: fn(() => announcedResult.promise) },
  play: async () => {
    const region = inCard().getByRole('status')
    await expect(region).toHaveAttribute('aria-live', 'polite')
    await expect(region).toHaveTextContent('')
    await press(TEST.button)
    await waitFor(() => expect(region).toHaveTextContent(TEST.running), WAIT)
    announcedResult.resolve({ ok: true })
    await waitFor(() => expect(region).toHaveTextContent(TEST.ok), WAIT)
    await expect(inCard().getByRole('status')).toBe(region)
  },
}

export const TestOk = testResultStory({ ok: true }, TEST.ok)
export const TestAuth = testResultStory(
  { ok: false, kind: 'auth', status: 401 },
  t('settings:providers.card.test.auth', { status: 401 }),
)
export const TestNetwork = testResultStory(
  { ok: false, kind: 'network' },
  t('settings:providers.card.test.network'),
)
export const TestTimeout = testResultStory(
  { ok: false, kind: 'timeout' },
  t('settings:providers.card.test.timeout'),
)
export const TestEmpty = testResultStory(
  { ok: false, kind: 'empty' },
  t('settings:providers.card.test.empty'),
)
export const TestHttp = testResultStory(
  { ok: false, kind: 'http', status: 502 },
  t('settings:providers.card.test.http', { status: 502 }),
)

// Boot registers every stored provider's key; a thrown message can carry it (a key in a URL).
const withAnthropicKeyKnown = () => {
  registerProviderSecrets({ apiKey: ANTHROPIC.apiKey })
  return () => __resetHttpCallKnownSecrets()
}

export const TestThrowShowsAGenericLine: Story = {
  beforeEach: withAnthropicKeyKnown,
  args: {
    onTest: fn(async (): Promise<TestProviderResult> => {
      throw new Error(`no catalog at https://api.example.test/v1/models?key=${ANTHROPIC.apiKey}`)
    }),
  },
  play: async () => {
    const logged = spyOn(logger, 'error').mockImplementation(() => {})
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.failed, {}, WAIT)).toBeVisible()
    await expect(logged).toHaveBeenCalledWith('action_layer.app_settings_test_failed', {
      providerId: ANTHROPIC.id,
      type: 'anthropic',
      error: 'no catalog at https://api.example.test/v1/models?key=***',
    })
  },
}

export const TestSendsTheTypedValues: Story = {
  args: {
    initialDraft: {
      key: { mode: 'replaced', value: 'sk-typed-0000000000' },
      endpoint: ' https://proxy.example/v1 ',
      customHeadersText: '{ "X-Org": "team-foo" }',
    },
  },
  play: async ({ args }) => {
    await press(TEST.button)
    await waitFor(() => expect(args.onTest).toHaveBeenCalledTimes(1), WAIT)
    await expect(testCall(args.onTest)[0]).toEqual({
      ...ANTHROPIC,
      apiKey: 'sk-typed-0000000000',
      endpoint: 'https://proxy.example/v1',
      customHeaders: { 'X-Org': 'team-foo' },
    })
  },
}

let testCalls = 0

export const NewTestAbortsTheRunningOne: Story = {
  beforeEach: () => {
    testCalls = 0
  },
  args: {
    onTest: fn(
      async (value: ProviderInstance, signal: AbortSignal): Promise<TestProviderResult> => {
        testCalls += 1
        return testCalls === 1 ? held(value, signal) : { ok: true }
      },
    ),
  },
  play: async ({ args }) => {
    const errors = spyOnErrors()
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.running, {}, WAIT)).toBeVisible()
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.ok, {}, WAIT)).toBeVisible()
    await expect(testCall(args.onTest, 0)[1].aborted).toBe(true)
    await expect(testCall(args.onTest, 1)[1].aborted).toBe(false)
    await expectQuietAbort(args.onTest, 0, errors)
    await settle()
    await expect(inCard().getByText(TEST.ok)).toBeVisible()
    await expect(inCard().queryByText(TEST.failed)).not.toBeInTheDocument()
  },
}

function wireEditAbortsTheTest(provider: ProviderInstance, edit: () => Promise<void>): Story {
  return {
    args: { provider, isDefault: false, onTest: fn(held) },
    play: async ({ args }) => {
      const errors = spyOnErrors()
      await press(TEST.button, provider)
      await expect(await inCard(provider).findByText(TEST.running, {}, WAIT)).toBeVisible()
      const [, signal] = testCall(args.onTest)
      await expect(signal.aborted).toBe(false)
      await edit()
      await waitFor(
        () => expect(inCard(provider).queryByText(TEST.running)).not.toBeInTheDocument(),
        WAIT,
      )
      await expect(signal.aborted).toBe(true)
      await expectQuietAbort(args.onTest, 0, errors)
      await settle()
      await expect(inCard(provider).queryByText(TEST.failed)).not.toBeInTheDocument()
    },
  }
}

export const KeyEditAbortsARunningTest = wireEditAbortsTheTest(ANTHROPIC, async () => {
  await press(KEY.edit)
  await userEvent.type(await visibleKeyInput(), 'x')
})

export const EndpointEditAbortsARunningTest = wireEditAbortsTheTest(OLLAMA, async () => {
  await userEvent.type(inCard(OLLAMA).getByRole('textbox', { name: FIELD.endpoint }), '/')
})

export const HeadersEditAbortsARunningTest = wireEditAbortsTheTest(OLLAMA, async () => {
  await press(FIELD.headers, OLLAMA)
  await userEvent.type(
    await inCard(OLLAMA).findByRole('textbox', { name: FIELD.headers }, WAIT),
    'x',
  )
})

export const UnmountAbortsARunningTest: Story = {
  args: { withUnmount: true, onTest: fn(held) },
  play: async ({ args }) => {
    const errors = spyOnErrors()
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.running, {}, WAIT)).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Unmount card' }))
    await waitFor(
      () => expect(screen.queryByTestId(`provider-card-${ANTHROPIC.id}`)).not.toBeInTheDocument(),
      WAIT,
    )
    await expect(testCall(args.onTest)[1].aborted).toBe(true)
    await expectQuietAbort(args.onTest, 0, errors)
  },
}

let lateResult = Promise.withResolvers<TestProviderResult>()

// A provider that ignores the abort and answers anyway: the answer describes the replaced key.
export const ALateResultAfterAKeyEditShowsNoLine: Story = {
  beforeEach: () => {
    lateResult = Promise.withResolvers<TestProviderResult>()
  },
  args: { onTest: fn(() => lateResult.promise) },
  play: async ({ args }) => {
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.running, {}, WAIT)).toBeVisible()
    await press(KEY.edit)
    await userEvent.type(await visibleKeyInput(), 'x')
    await waitFor(() => expect(inCard().queryByText(TEST.running)).not.toBeInTheDocument(), WAIT)
    await expect(testCall(args.onTest)[1].aborted).toBe(true)
    lateResult.resolve({ ok: true })
    await lateResult.promise
    await settle()
    await expect(inCard().queryByText(TEST.ok)).not.toBeInTheDocument()
  },
}

export const AResultLineClearsOnAKeyEdit: Story = {
  play: async () => {
    await press(TEST.button)
    await expect(await inCard().findByText(TEST.ok, {}, WAIT)).toBeVisible()
    await press(KEY.edit)
    await userEvent.type(await visibleKeyInput(), 'x')
    await waitFor(() => expect(inCard().queryByText(TEST.ok)).not.toBeInTheDocument(), WAIT)
  },
}

const COMPACT_HEADERS = '{"X-Org":"team-foo","X-Team":"writers"}'

/** A Save's reset indents the headers it saved: the request is the same, so the line stays. */
export const ASaveThatReformatsHeadersKeepsTheTestLine: Story = {
  args: {
    provider: OLLAMA,
    isDefault: false,
    initialDraft: { customHeadersText: COMPACT_HEADERS },
    storedChange: { customHeaders: { 'X-Org': 'team-foo', 'X-Team': 'writers' } },
    storedChangeResetsDraft: true,
  },
  play: async () => {
    await press(TEST.button, OLLAMA)
    await expect(await inCard(OLLAMA).findByText(TEST.ok, {}, WAIT)).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: APPLY_STORED_CHANGE }))
    await press(FIELD.headers, OLLAMA)
    await expect(
      await inCard(OLLAMA).findByRole('textbox', { name: FIELD.headers }, WAIT),
    ).toHaveValue('{\n  "X-Org": "team-foo",\n  "X-Team": "writers"\n}')
    await settle()
    await expect(inCard(OLLAMA).getByText(TEST.ok)).toBeVisible()
  },
}

/** A new layout or order of the same headers sends the same request: the run goes on. */
export const ReformattingHeadersKeepsARunningTest: Story = {
  args: {
    provider: OLLAMA,
    isDefault: false,
    initialDraft: { customHeadersText: COMPACT_HEADERS },
    onTest: fn(held),
  },
  play: async ({ args }) => {
    await press(TEST.button, OLLAMA)
    await expect(await inCard(OLLAMA).findByText(TEST.running, {}, WAIT)).toBeVisible()
    await press(FIELD.headers, OLLAMA)
    const headers = await inCard(OLLAMA).findByRole('textbox', { name: FIELD.headers }, WAIT)
    await userEvent.type(headers, '{Enter}')
    await expect(headers).toHaveValue(`${COMPACT_HEADERS}\n`)
    await userEvent.keyboard('{Control>}a{/Control}')
    await userEvent.paste('{"X-Team":"writers","X-Org":"team-foo"}')
    await expect(headers).toHaveValue('{"X-Team":"writers","X-Org":"team-foo"}')
    await settle()
    await expect(testCall(args.onTest)[1].aborted).toBe(false)
    await expect(inCard(OLLAMA).getByText(TEST.running)).toBeVisible()
  },
}

// ── Refresh ────────────────────────────────────────────────────────────────

function refreshWaitsForASave(
  provider: ProviderInstance,
  initialDraft: Partial<ProviderCardDraft>,
): Story {
  return {
    args: { provider, isDefault: false, initialDraft },
    play: async ({ args }) => {
      const refresh = inCard(provider).getByRole('button', { name: REFRESH.saveFirst })
      await expect(refresh).toBeDisabled()
      await expect(refresh.closest('[title]')).toHaveAttribute('title', REFRESH.saveFirst)
      await expect(args.onRefresh).not.toHaveBeenCalled()
    },
  }
}

export const RefreshWaitsForTheKey = refreshWaitsForASave(ANTHROPIC, {
  key: { mode: 'replaced', value: 'sk-ant-new-0000000001' },
})
export const RefreshWaitsForTheEndpoint = refreshWaitsForASave(ANTHROPIC, {
  endpoint: 'https://proxy.example/v1',
})
export const RefreshWaitsForTheHeaders = refreshWaitsForASave(OLLAMA, {
  customHeadersText: '{ "X-Org": "team-foo" }',
})

export const RefreshIgnoresANameEdit: Story = {
  args: { initialDraft: { displayName: 'Anthropic (work)' } },
  play: async ({ args }) => {
    const refresh = inCard().getByRole('button', { name: REFRESH.label })
    await expect(refresh).toBeEnabled()
    await userEvent.click(refresh)
    await waitFor(() => expect(args.onRefresh).toHaveBeenCalledTimes(1), WAIT)
    await waitFor(
      () => expect(inCard().getByRole('button', { name: REFRESH.label })).toBeEnabled(),
      WAIT,
    )
    await expect(refreshRegion()).toBeEmptyDOMElement()
  },
}

let announcedRefresh = Promise.withResolvers<ProviderCardRefreshOutcome>()

/** The failure line lands in an assertive region mounted before it, so it is announced. */
export const RefreshFailureAnnouncesThroughALiveRegion: Story = {
  beforeEach: () => {
    announcedRefresh = Promise.withResolvers<ProviderCardRefreshOutcome>()
  },
  args: { onRefresh: fn(() => announcedRefresh.promise) },
  play: async () => {
    const region = refreshRegion()
    await expect(region).toHaveAttribute('aria-live', 'assertive')
    await expect(region).toBeEmptyDOMElement()
    await press(REFRESH.label)
    await expect(
      await inCard().findByRole('button', { name: REFRESH.running }, WAIT),
    ).toBeDisabled()
    announcedRefresh.resolve({ ok: false, kind: 'network' })
    await waitFor(
      () => expect(region).toHaveTextContent(t('settings:providers.card.refresh.failed.network')),
      WAIT,
    )
    await expect(refreshRegion()).toBe(region)
  },
}

function refreshFailureStory(outcome: ProviderCardRefreshOutcome, line: string): Story {
  return {
    args: { onRefresh: fn(async () => outcome) },
    play: async () => {
      await press(REFRESH.label)
      await waitFor(() => expect(refreshRegion()).toHaveTextContent(line), WAIT)
      await waitFor(
        () => expect(inCard().getByRole('button', { name: REFRESH.label })).toBeEnabled(),
        WAIT,
      )
    },
  }
}

export const RefreshFailureNamesItsKind = refreshFailureStory(
  { ok: false, kind: 'network' },
  t('settings:providers.card.refresh.failed.network'),
)
export const RefreshHttpFailureNamesItsStatus = refreshFailureStory(
  { ok: false, kind: 'http', status: 503 },
  t('settings:providers.card.refresh.failed.http', { status: 503 }),
)

// The line describes the stored values the refresh used: a write that replaces them clears it.
function refreshLineClearsOn(
  provider: ProviderInstance,
  storedChange: Partial<ProviderInstance>,
): Story {
  return {
    args: {
      provider,
      storedChange,
      onRefresh: fn(
        async (): Promise<ProviderCardRefreshOutcome> => ({ ok: false, kind: 'auth', status: 401 }),
      ),
    },
    play: async () => {
      await press(REFRESH.label, provider)
      await waitFor(
        () =>
          expect(refreshRegion(provider)).toHaveTextContent(
            t('settings:providers.card.refresh.failed.auth'),
          ),
        WAIT,
      )
      await userEvent.click(screen.getByRole('button', { name: APPLY_STORED_CHANGE }))
      await waitFor(() => expect(refreshRegion(provider)).toBeEmptyDOMElement(), WAIT)
    },
  }
}

export const RefreshLineClearsOnASavedKey = refreshLineClearsOn(ANTHROPIC, {
  apiKey: 'sk-ant-api03-1111111111b4e',
})
export const RefreshLineClearsOnASavedEndpoint = refreshLineClearsOn(OLLAMA, {
  endpoint: 'http://localhost:11435/v1',
})
export const RefreshLineClearsOnSavedHeaders = refreshLineClearsOn(OLLAMA, {
  customHeaders: { 'X-Team': 'writers' },
})
export const RefreshLineClearsOnAClearedCache = refreshLineClearsOn(ANTHROPIC, {
  cachedModels: undefined,
  cachedAt: undefined,
})

/** A rename doesn't change what the refresh sent, so its line stays. */
export const RefreshLineSurvivesARename: Story = {
  args: {
    storedChange: { displayName: 'Anthropic (work)' },
    onRefresh: fn(
      async (): Promise<ProviderCardRefreshOutcome> => ({ ok: false, kind: 'auth', status: 401 }),
    ),
  },
  play: async () => {
    await press(REFRESH.label)
    await waitFor(
      () =>
        expect(refreshRegion()).toHaveTextContent(t('settings:providers.card.refresh.failed.auth')),
      WAIT,
    )
    await userEvent.click(screen.getByRole('button', { name: APPLY_STORED_CHANGE }))
    await waitFor(
      () =>
        expect(
          inCard().getByRole('button', {
            name: headerLabel({ ...ANTHROPIC, displayName: 'Anthropic (work)' }),
          }),
        ).toBeVisible(),
      WAIT,
    )
    await expect(refreshRegion()).toHaveTextContent(
      t('settings:providers.card.refresh.failed.auth'),
    )
  },
}

let refreshGate = Promise.withResolvers<ProviderCardRefreshOutcome>()

function refreshShowsNoLine(outcome: ProviderCardRefreshOutcome): Story {
  return {
    beforeEach: () => {
      refreshGate = Promise.withResolvers<ProviderCardRefreshOutcome>()
    },
    args: { onRefresh: fn(() => refreshGate.promise) },
    play: async () => {
      await press(REFRESH.label)
      await expect(
        await inCard().findByRole('button', { name: REFRESH.running }, WAIT),
      ).toBeDisabled()
      refreshGate.resolve(outcome)
      await waitFor(
        () => expect(inCard().getByRole('button', { name: REFRESH.label })).toBeEnabled(),
        WAIT,
      )
      await expect(refreshRegion()).toBeEmptyDOMElement()
    },
  }
}

/** A refresh that throws past the write helper is logged, key redacted, and leaves no line. */
export const RefreshThrowIsLoggedRedacted: Story = {
  beforeEach: withAnthropicKeyKnown,
  args: {
    onRefresh: fn(async (): Promise<ProviderCardRefreshOutcome> => {
      throw new Error(`refused ${ANTHROPIC.apiKey}`)
    }),
  },
  play: async () => {
    const errors = spyOnErrors()
    await press(REFRESH.label)
    await waitFor(
      () =>
        expect(errors).toHaveBeenCalledWith('action_layer.app_settings_refresh_failed', {
          providerId: ANTHROPIC.id,
          error: 'refused ***',
        }),
      WAIT,
    )
    await waitFor(
      () => expect(inCard().getByRole('button', { name: REFRESH.label })).toBeEnabled(),
      WAIT,
    )
    await expect(refreshRegion()).toBeEmptyDOMElement()
  },
}

/** A failure for stored values a save replaced mid-refresh names the old key: no line. */
export const ALateRefreshFailureAfterASavedKeyShowsNoLine: Story = {
  beforeEach: () => {
    refreshGate = Promise.withResolvers<ProviderCardRefreshOutcome>()
  },
  args: {
    storedChange: { apiKey: 'sk-ant-api03-1111111111b4e' },
    onRefresh: fn(() => refreshGate.promise),
  },
  play: async () => {
    await press(REFRESH.label)
    await expect(
      await inCard().findByRole('button', { name: REFRESH.running }, WAIT),
    ).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: APPLY_STORED_CHANGE }))
    await expect(await inCard().findByText(`${DOTS}b4e`, {}, WAIT)).toBeVisible()
    refreshGate.resolve({ ok: false, kind: 'auth', status: 401 })
    await waitFor(
      () => expect(inCard().getByRole('button', { name: REFRESH.label })).toBeEnabled(),
      WAIT,
    )
    await settle()
    await expect(refreshRegion()).toBeEmptyDOMElement()
  },
}

export const RefreshSupersededShowsNoLine = refreshShowsNoLine({ ok: false, kind: 'superseded' })
export const RefreshAlreadyToastedShowsNoLine = refreshShowsNoLine({ ok: false, kind: 'toasted' })

function textHead(count: number): string {
  return t('settings:providers.models.sections.headLabel', {
    name: t('settings:providers.models.sections.text'),
    count: t('settings:providers.models.sections.count', { count }),
  })
}

/**
 * An endpoint-changing save wipes the cache mid-refresh: `superseded` shows nothing, the
 * sections show the store.
 */
export const SupersededAfterAnEndpointWipeShowsTheStore: Story = {
  beforeEach: () => {
    refreshGate = Promise.withResolvers<ProviderCardRefreshOutcome>()
  },
  args: {
    provider: WIPEABLE,
    isDefault: false,
    storedChange: {
      endpoint: 'http://localhost:8080/v1',
      cachedModels: undefined,
      cachedAt: undefined,
    },
    storedChangeResetsDraft: true,
    onRefresh: fn(() => refreshGate.promise),
  },
  play: async () => {
    const c = inCard(WIPEABLE)
    const text = within(c.getByTestId('model-section-text'))
    await userEvent.click(text.getByRole('button', { name: textHead(3) }))
    await expect(await text.findByTestId('model-row-text-qwen2.5:32b', {}, WAIT)).toBeVisible()

    await press(REFRESH.label, WIPEABLE)
    await expect(await c.findByRole('button', { name: REFRESH.running }, WAIT)).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: APPLY_STORED_CHANGE }))
    refreshGate.resolve({ ok: false, kind: 'superseded' })

    await waitFor(() => expect(c.getByRole('button', { name: REFRESH.label })).toBeEnabled(), WAIT)
    await expect(refreshRegion(WIPEABLE)).toBeEmptyDOMElement()
    await expect(c.getByText(t('settings:providers.card.models.notFetched'))).toBeVisible()
    await expect(text.getByRole('button', { name: textHead(1) })).toBeVisible()
    expect(text.queryByTestId('model-row-text-qwen2.5:32b')).not.toBeInTheDocument()
    await expect(text.getByTestId('model-row-text-my-finetune')).toBeVisible()
  },
}

export const ProbedEntryReadsNotFetched: Story = {
  args: { provider: PROBED, isDefault: false },
  play: async () => {
    await expect(
      inCard(PROBED).getByText(t('settings:providers.card.models.notFetched')),
    ).toBeVisible()
  },
}

// ── The ⋯ menu ─────────────────────────────────────────────────────────────

function renameStory(initialExpanded: boolean): Story {
  return {
    args: { initialExpanded },
    play: async () => {
      await openMenu()
      await userEvent.click(await screen.findByRole('menuitem', { name: MENU.rename }, WAIT))
      await inCard().findByRole('textbox', { name: FIELD.name }, WAIT)
      await waitFor(
        () => expect(inCard().getByRole('textbox', { name: FIELD.name })).toHaveFocus(),
        WAIT,
      )
      // The closed menu hands focus back to its trigger a tick later; the field must keep it.
      await new Promise((resolve) => setTimeout(resolve, 150))
      await expect(inCard().getByRole('textbox', { name: FIELD.name })).toHaveFocus()
    },
  }
}

export const RenameExpandsAndFocusesTheName = renameStory(false)
export const RenameFocusesTheNameOnAnOpenCard = renameStory(true)

export const SetAsDefaultAbsentOnTheDefault: Story = {
  play: async () => {
    await openMenu()
    // The popover fades in from opacity 0 on web.
    await waitFor(
      () => expect(screen.getByRole('menuitem', { name: MENU.rename })).toBeVisible(),
      WAIT,
    )
    await expect(screen.getByRole('menuitem', { name: MENU.clearModelCache })).toBeVisible()
    await expect(screen.queryByRole('menuitem', { name: MENU.setDefault })).not.toBeInTheDocument()
  },
}

export const MenuWritesRunAtOnce: Story = {
  args: { isDefault: false },
  play: async ({ args }) => {
    await openMenu()
    await userEvent.click(await screen.findByRole('menuitem', { name: MENU.setDefault }, WAIT))
    await expect(args.onSetDefault).toHaveBeenCalledTimes(1)
    await waitFor(
      () => expect(screen.queryByRole('menuitem', { name: MENU.rename })).not.toBeInTheDocument(),
      WAIT,
    )
    await openMenu()
    await userEvent.click(await screen.findByRole('menuitem', { name: MENU.clearModelCache }, WAIT))
    await expect(args.onClearModelCache).toHaveBeenCalledTimes(1)
    await expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  },
}

/** `Remove` ends every card's menu, the default's included, and hands the press to the panel. */
function removeStory(isDefault: boolean, entries: string[]): Story {
  return {
    args: { isDefault },
    play: async ({ args }) => {
      await openMenu()
      // The popover fades in from opacity 0 on web.
      await waitFor(
        () => expect(screen.getByRole('menuitem', { name: MENU.rename })).toBeVisible(),
        WAIT,
      )
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(entries)
      await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }))
      await expect(args.onRemove).toHaveBeenCalledTimes(1)
      await expect(args.onSetDefault).not.toHaveBeenCalled()
    },
  }
}

export const RemoveEndsTheMenu = removeStory(false, [
  'Rename',
  'Set as default',
  'Clear model cache',
  'Remove',
])
export const RemoveEndsTheDefaultsMenu = removeStory(true, [
  'Rename',
  'Clear model cache',
  'Remove',
])

// ── Invalid drafts ─────────────────────────────────────────────────────────

function invalidDraftStory(
  provider: ProviderInstance,
  initialDraft: Partial<ProviderCardDraft>,
  reason: string,
  options: { open?: string; blocksTest: boolean },
): Story {
  return {
    args: { provider, isDefault: false, initialDraft },
    play: async () => {
      const c = inCard(provider)
      if (options.open !== undefined) await press(options.open, provider)
      await expect(await c.findByText(reason, {}, WAIT)).toBeVisible()
      const test = c.getByRole('button', { name: TEST.button })
      if (options.blocksTest) {
        await expect(test).toBeDisabled()
        await expect(test.closest('[title]')).toHaveAttribute('title', reason)
      } else {
        await expect(test).toBeEnabled()
      }
    },
  }
}

export const BlankNameShowsItsReason = invalidDraftStory(
  ANTHROPIC,
  { displayName: '   ' },
  FAULT.blankName,
  { blocksTest: false },
)
export const UnsendableKeyShowsItsReason = invalidDraftStory(
  ANTHROPIC,
  { key: { mode: 'replaced', value: 'sk-ant​-0001' } },
  FAULT.unsendableKey,
  { blocksTest: true },
)
export const MissingEndpointShowsItsReason = invalidDraftStory(
  OLLAMA,
  { endpoint: '' },
  FAULT.endpointRequired,
  { blocksTest: true },
)
export const SchemelessEndpointShowsItsReason = invalidDraftStory(
  OLLAMA,
  { endpoint: 'localhost:11434/v1' },
  FAULT.endpointNotUrl,
  { blocksTest: true },
)
export const OverrideNotAUrlShowsItsReason = invalidDraftStory(
  NIM,
  { endpoint: 'ftp://proxy.example' },
  FAULT.endpointNotUrl,
  { open: ENDPOINT_OVERRIDE, blocksTest: true },
)
export const HeadersNotJsonShowsItsReason = invalidDraftStory(
  OLLAMA,
  { customHeadersText: '{ "X-Org": ' },
  FAULT.headersJson,
  { open: FIELD.headers, blocksTest: true },
)
export const DroppedHeaderShowsItsReason = invalidDraftStory(
  OLLAMA,
  { customHeadersText: '{ "Cookie": "a=b" }' },
  FAULT.droppedCookie,
  { open: FIELD.headers, blocksTest: true },
)

export const BlankNameKeepsAWireFaultShowing: Story = {
  args: {
    provider: OLLAMA,
    isDefault: false,
    initialDraft: { displayName: '', endpoint: 'localhost:11434/v1' },
  },
  play: async () => {
    const c = inCard(OLLAMA)
    await expect(c.getByText(FAULT.blankName)).toBeVisible()
    await expect(c.getByText(FAULT.endpointNotUrl)).toBeVisible()
    const test = c.getByRole('button', { name: TEST.button })
    await expect(test).toBeDisabled()
    await expect(test.closest('[title]')).toHaveAttribute('title', FAULT.endpointNotUrl)
  },
}

// ── Tablet and phone ───────────────────────────────────────────────────────

function tierStory(
  provider: ProviderInstance,
  globals: typeof TABLET,
  tier: 'tablet' | 'phone',
  buttons: readonly string[],
): Story {
  return {
    args: { provider, isDefault: provider === ANTHROPIC, frame: 'narrow' },
    globals,
    play: async () => {
      await waitForTier(tier, WAIT)
      const c = inCard(provider)
      const header = c.getByRole('button', { name: headerLabel(provider) })
      if (tier === 'phone') {
        await expect(header.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
      }
      await expect(c.getByRole('textbox', { name: FIELD.name })).toBeVisible()
      for (const name of buttons) await expect(c.getByRole('button', { name })).toBeVisible()
    },
  }
}

export const NativeExpandedTablet = tierStory(ANTHROPIC, TABLET, 'tablet', [
  KEY.edit,
  KEY.remove,
  TEST.button,
])
export const CompatibleExpandedTablet = tierStory(OLLAMA, TABLET, 'tablet', [KEY.add, TEST.button])
export const NativeExpandedPhone = tierStory(ANTHROPIC, PHONE, 'phone', [
  KEY.edit,
  KEY.remove,
  TEST.button,
])
export const CompatibleExpandedPhone = tierStory(OLLAMA, PHONE, 'phone', [KEY.add, TEST.button])

export const NativeCollapsedPhone: Story = {
  args: { initialExpanded: false, frame: 'narrow' },
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const header = inCard().getByRole('button', { name: headerLabel(ANTHROPIC) })
    await expect(header.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await expect(inCard().queryByRole('textbox', { name: FIELD.name })).not.toBeInTheDocument()
  },
}

// ── The embedding row's probe and the card's draft ─────────────────────────

async function openMatryoshkaEditor(provider: ProviderInstance, modelId: string) {
  await userEvent.click(inCard(provider).getByTestId('model-section-embedding-head'))
  const row = await inCard(provider).findByTestId(`model-row-embedding-${modelId}`, {}, WAIT)
  await userEvent.click(within(row).getByTestId('model-matryoshka-badge'))
  const dialog = await screen.findByRole('dialog', { name: MATRYOSHKA.title(modelId) }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return within(dialog).getByRole('button', { name: MATRYOSHKA.probeNow })
}

/** The probe sends the stored key: a replaced key in the draft disables `Probe now`, saying why. */
export const ProbeNowWaitsForASavedKey: Story = {
  args: {
    provider: EMBEDDER,
    isDefault: false,
    initialDraft: { key: { mode: 'replaced', value: 'sk-new-0001' } },
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const probe = await openMatryoshkaEditor(EMBEDDER, 'nomic-embed-text')
    await expect(probe).toHaveAttribute('aria-disabled', 'true')
    await expect(probe.closest('[title]')).toHaveAttribute('title', MATRYOSHKA.saveFirst)
  },
}

/** A custom header edited alone disables it too: the probe would send the stored headers. */
export const ProbeNowWaitsForSavedHeaders: Story = {
  args: {
    provider: EMBEDDER,
    isDefault: false,
    initialDraft: { customHeadersText: '{ "X-Org": "acme" }' },
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const probe = await openMatryoshkaEditor(EMBEDDER, 'nomic-embed-text')
    await expect(probe).toHaveAttribute('aria-disabled', 'true')
    await expect(probe.closest('[title]')).toHaveAttribute('title', MATRYOSHKA.saveFirst)
  },
}

/** A rename sends nothing new: `Probe now` stays enabled. */
export const ProbeNowIgnoresARename: Story = {
  args: { provider: EMBEDDER, isDefault: false, initialDraft: { displayName: 'Renamed box' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const probe = await openMatryoshkaEditor(EMBEDDER, 'nomic-embed-text')
    await expect(probe).not.toHaveAttribute('aria-disabled', 'true')
  },
}

// ── Embedding batch limit ──────────────────────────────────────────────────

/** A native type doesn't embed in v1, so its card has no batch limit. */
export const BatchLimitIsAbsentOnANativeCard: Story = {
  play: async () => {
    await expect(inCard().getByRole('textbox', { name: FIELD.name })).toBeVisible()
    expect(inCard().queryByRole('button', { name: BATCH.heading })).toBeNull()
  },
}

/** Collapsed below Custom headers; open, one field with its default, its fault and its help. */
export const BatchLimitOnACompatibleCard: Story = {
  args: { provider: OLLAMA, isDefault: false },
  play: async () => {
    const c = inCard(OLLAMA)
    const disclosure = c.getByRole('button', { name: BATCH.heading })
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    expect(c.queryByRole('textbox', { name: BATCH.label })).toBeNull()
    const headers = c.getByRole('button', { name: FIELD.headers })
    // No summary, so nothing to describe either with.
    for (const toggle of [disclosure, headers]) {
      await expect(toggle).not.toHaveAttribute('aria-describedby')
    }
    expect(disclosure.getBoundingClientRect().top).toBeGreaterThan(
      headers.getBoundingClientRect().top,
    )

    await userEvent.click(disclosure)
    const field = await c.findByRole('textbox', { name: BATCH.label }, WAIT)
    await expect(field).toHaveValue('')
    await expect(field).toHaveAttribute('placeholder', '64,000 (default)')
    await expect(c.getByText(BATCH.help)).toBeVisible()

    await userEvent.type(field, '0')
    await expect(await c.findByText(NOT_POSITIVE, {}, WAIT)).toBeVisible()
    await userEvent.clear(field)
    await userEvent.type(field, '8192')
    await expect(field).toHaveValue('8192')
    expect(c.queryByText(NOT_POSITIVE)).toBeNull()
  },
}

/** The summary names a stored limit. */
export const BatchLimitSummaryShowsTheStoredFigure: Story = {
  args: { provider: { ...OLLAMA, embedBatchTokenLimit: 8192 }, isDefault: false },
  play: async () => {
    const disclosure = inCard(OLLAMA).getByRole('button', { name: BATCH.heading })
    await expect(within(disclosure).getByText('· 8,192 tokens')).toBeVisible()
  },
}
