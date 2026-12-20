import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  expect,
  fn,
  screen,
  userEvent,
  waitFor,
  within,
  type UserEventObject,
} from 'storybook/test'

import { SettingsShell, type RailGroup } from '@/components/shells/settings-shell'
import { Button } from '@/components/ui/button'
import { pressSheetScrim } from '@/components/ui/sheet-scrim-probe'
import { Text } from '@/components/ui/text'
import { Toaster } from '@/components/ui/toast'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CapabilityOverrideChange, ProviderEmbeddingDimResult } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'
import { toastStore } from '@/lib/toast'

import { TEXT_BADGES, type BadgeCapability, type BadgeVisual } from './capability-badge'
import { LONGEST_FIXTURE_ID, providerWithModels } from './model-fixtures'
import { ModelSection, type ModelListHandlers, type ModelSectionHandle } from './model-section'
import {
  buildModelSections,
  planCustomIdAdd,
  type ModelRowData,
  type ModelSectionKind,
} from './model-sections'
import { ProvidersPanel } from './providers-panel'
import { AppSettingsSaveSessionProvider, useAppSettingsSaveSession } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'
import type { ProvidersLanding } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { ROW_SHIFT_QUIET_MS } from './use-row-shift-guard'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE_360 = { viewport: { value: 'phone360' }, density: 'compact' }
const PHONE = { viewport: { value: 'phone390' } }

function idAt(rows: readonly ModelRowData[], index: number): string {
  const row = rows[index]
  if (row === undefined) throw new Error(`The fixture has no row ${index}`)
  return row.id
}

const SMALL: ProviderInstance = {
  id: 'prov_small',
  type: 'openai-compatible',
  displayName: 'Small box',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'alpha', listed: true, capabilities: { contextWindow: 32768 } },
    { id: 'beta', listed: true, capabilities: { reasoning: true } },
    { id: 'gamma', listed: true },
  ],
  cachedAt: Date.UTC(2026, 11, 1),
  customModelIds: ['my-finetune'],
}
// What an endpoint change leaves: the cache wiped, the custom id kept.
const SMALL_WIPED: ProviderInstance = {
  id: SMALL.id,
  type: SMALL.type,
  displayName: SMALL.displayName,
  apiKey: '',
  endpoint: 'http://localhost:9999/v1',
  favoriteModelIds: [],
  customModelIds: ['my-finetune'],
}
// A refresh that lists one more model ahead of the others, moving every row down one.
const SMALL_REFRESHED: ProviderInstance = {
  ...SMALL,
  cachedModels: [{ id: 'aardvark', listed: true }, ...(SMALL.cachedModels ?? [])],
}
// A write that moves no row: an override on another model.
const SMALL_OVERRIDDEN: ProviderInstance = {
  ...SMALL,
  capabilityOverrides: { beta: { reasoning: false } },
}
const NARROW: ProviderInstance = {
  ...SMALL,
  id: 'prov_narrow',
  customModelIds: [LONGEST_FIXTURE_ID],
}
// Twelve Text rows, past the inline ten, so the inline list is the two favourites.
const FILTERS: ProviderInstance = {
  id: 'prov_filters',
  type: 'openai-compatible',
  displayName: 'Filters',
  apiKey: '',
  endpoint: 'http://localhost:4000/v1',
  favoriteModelIds: ['m-02', 'm-07'],
  cachedModels: [
    { id: 'm-01', listed: true, capabilities: { reasoning: true } },
    { id: 'm-02', listed: true, capabilities: { structuredOutput: true } },
    { id: 'm-03', listed: true, capabilities: { reasoning: true, structuredOutput: true } },
    ...['m-04', 'm-05', 'm-06', 'm-07', 'm-08', 'm-09', 'm-10', 'm-11', 'm-12'].map((id) => ({
      id,
      listed: true as const,
    })),
  ],
  cachedAt: Date.UTC(2026, 11, 1),
}
// A custom id and a listed one in each section.
const MIXED: ProviderInstance = {
  id: 'prov_mixed',
  type: 'openai-compatible',
  displayName: 'Mixed',
  apiKey: '',
  endpoint: 'http://localhost:5000/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'listed-chat', listed: true },
    { id: 'listed-embed', listed: true, capabilities: { embedding: true } },
  ],
  cachedAt: Date.UTC(2026, 11, 1),
  customModelIds: ['custom-chat', 'custom-embed'],
  capabilityOverrides: { 'custom-embed': { embedding: true } },
}
const NATIVE: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-api03-0001',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'claude-sonnet-4-7', listed: true },
    { id: 'voyage-3', listed: true, capabilities: { embedding: true } },
  ],
  cachedAt: Date.UTC(2026, 11, 1),
}
const CATALOG = providerWithModels(340, { id: 'prov_catalog', displayName: 'Catalog' })
const CATALOG_TEXT = buildModelSections(CATALOG).text.rows
const TOP_ID = idAt(CATALOG_TEXT, 0)
// Far below the first window, and not a favourite, so only `View all` shows it.
const DEEP_ID = idAt(
  CATALOG_TEXT.filter((row) => !row.favorite),
  250,
)
const TOP_MATCHES = CATALOG_TEXT.filter((row) =>
  row.id.toLowerCase().includes(TOP_ID.toLowerCase()),
).length

const SECTION_NAME: Readonly<Record<ModelSectionKind, string>> = {
  text: t('settings:providers.models.sections.text'),
  embedding: t('settings:providers.models.sections.embedding'),
}
const ADD = {
  open: t('settings:providers.models.sections.addCustom.open'),
  input: t('settings:providers.models.sections.addCustom.inputLabel'),
  empty: t('settings:providers.models.sections.addCustom.empty'),
  submit: t('settings:providers.models.sections.addCustom.submit'),
  cancel: t('settings:providers.models.sections.addCustom.cancel'),
}
const SEARCH = t('settings:providers.models.sections.searchLabel')
const COLLAPSE = t('settings:providers.models.sections.collapse')
const REVEAL = 'Reveal the deep row'
const HIGHLIGHT = 'Highlight the add control'

function headLabel(kind: ModelSectionKind, count: number | null): string {
  return t('settings:providers.models.sections.headLabel', {
    name: SECTION_NAME[kind],
    count:
      count === null
        ? t('settings:providers.models.sections.none')
        : t('settings:providers.models.sections.count', { count }),
  })
}
const viewAll = (count: number) => t('settings:providers.models.sections.viewAll', { count })
const duplicate = (model: string) =>
  t('settings:providers.models.sections.addCustom.duplicate', { model })
const windowTitle = (model: string) => t('settings:providers.models.window.title', { model })
const favoriteLabel = (model: string) => t('settings:providers.models.row.favorite', { model })
const removeLabel = (model: string) => t('settings:providers.models.row.remove', { model })

function badgeName(capability: BadgeCapability, visual: BadgeVisual): string {
  return t(`settings:providers.models.badgeState.${visual}`, {
    capability: t(`settings:providers.models.badges.${capability}`),
  })
}

function handlers(overrides: Partial<ModelListHandlers> = {}): ModelListHandlers {
  return {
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
    ...overrides,
  }
}

const seed = (providers: ProviderInstance[]) => async () => {
  await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
}

// Plays call the section's `closeEditor()` through a window event: a press on a harness button
// would land on an open Sheet's scrim.
const CLOSE_EDITOR = 'story:model-section-close-editor'

type CloseRecord = {
  status: 'idle' | 'pending' | 'resolved'
  /** Whether `closeEditor()` had resolved when the task that called it ended. */
  afterOneTask: 'pending' | 'resolved' | null
  /** An editor dialog's top when `closeEditor()` resolved; null when none was in the document. */
  dialogTop: number | null
}

type HarnessProps = {
  providerId: string
  kind: ModelSectionKind
  handlers: ModelListHandlers
  /** A row the story's button reveals through the section's handle. */
  revealId?: string
  /** Shows a button that highlights the add control through the handle. */
  highlight?: boolean
}

/** The section as a provider card holds it: built from the stored provider, re-read on each write. */
function SectionHarness({
  providerId,
  kind,
  handlers: bound,
  revealId,
  highlight = false,
}: HarnessProps) {
  const provider = appSettingsStore.useAppSettings((s) =>
    s.providers.find((candidate) => candidate.id === providerId),
  )
  const section = useRef<ModelSectionHandle>(null)
  const [revealed, setRevealed] = useState('')
  const [closeRecord, setCloseRecord] = useState<CloseRecord>({
    status: 'idle',
    afterOneTask: null,
    dialogTop: null,
  })
  useEffect(() => {
    const closeEditor = () => {
      const handle = section.current
      if (handle === null) return
      let resolved = false
      setCloseRecord({ status: 'pending', afterOneTask: null, dialogTop: null })
      void handle.closeEditor().then(() => {
        resolved = true
        const dialogTop = document.querySelector('[role="dialog"]')?.getBoundingClientRect().top
        setCloseRecord((current) => ({
          ...current,
          status: 'resolved',
          dialogTop: dialogTop ?? null,
        }))
      })
      setTimeout(() => {
        const afterOneTask = resolved ? 'resolved' : 'pending'
        setCloseRecord((current) => ({ ...current, afterOneTask }))
      }, 0)
    }
    window.addEventListener(CLOSE_EDITOR, closeEditor)
    return () => window.removeEventListener(CLOSE_EDITOR, closeEditor)
  }, [])
  const closeStatus = `${closeRecord.status} ${closeRecord.afterOneTask ?? 'unset'}`
  const reveal = () => {
    if (revealId === undefined) return
    void section.current
      ?.revealRow(revealId)
      .then((view) => setRevealed(view === null ? 'none' : 'row'))
  }
  const highlightAdd = () => {
    void section.current
      ?.highlightAddControl()
      .then((view) => setRevealed(view === null ? 'none' : 'add'))
  }
  return (
    <View className="gap-3 p-4">
      <TierMark />
      {revealId !== undefined ? (
        <Button variant="ghost" size="sm" onPress={reveal}>
          <Text>{REVEAL}</Text>
        </Button>
      ) : null}
      {highlight ? (
        <Button variant="ghost" size="sm" onPress={highlightAdd}>
          <Text>{HIGHLIGHT}</Text>
        </Button>
      ) : null}
      <Text testID="revealed">{revealed}</Text>
      <Text testID="close-status">{closeStatus}</Text>
      <Text testID="close-dialog-top">
        {closeRecord.dialogTop === null ? 'none' : String(closeRecord.dialogTop)}
      </Text>
      {provider === undefined ? null : (
        <View className="rounded-md border border-border px-3">
          <ModelSection
            ref={section}
            provider={provider}
            {...(kind === 'text' ? { kind } : { kind, wireDirty: false })}
            handlers={bound}
            testID={`model-section-${kind}`}
          />
        </View>
      )}
    </View>
  )
}

const meta: Meta<typeof SectionHarness> = {
  title: 'Compounds/AppSettings/ModelList',
  component: SectionHarness,
  parameters: {
    layout: 'fullscreen',
    // No built-in key is 360 px wide, and an unknown key silently falls back to desktop.
    viewport: {
      options: {
        phone360: {
          name: 'Phone 360',
          styles: { width: '360px', height: '800px' },
          type: 'mobile',
        },
      },
    },
  },
  args: { providerId: SMALL.id, kind: 'text', handlers: handlers() },
}
export default meta
type Story = StoryObj<typeof SectionHarness>

async function expandSection(kind: ModelSectionKind): Promise<void> {
  const head = await screen.findByTestId(`model-section-${kind}-head`, {}, WAIT)
  await userEvent.click(head)
  await waitFor(() => expect(head).toHaveAttribute('aria-expanded', 'true'), WAIT)
}

const findRow = (kind: ModelSectionKind, modelId: string) =>
  screen.findByTestId(`model-row-${kind}-${modelId}`, {}, WAIT)

async function openViewAll(count: number): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: viewAll(count) }, WAIT))
}

async function openEditorOf(modelId: string): Promise<HTMLElement> {
  await userEvent.click(within(await findRow('text', modelId)).getByTestId('model-window-chip'))
  const dialog = await screen.findByRole('dialog', { name: windowTitle(modelId) }, WAIT)
  // The Popover fades in once it has measured its anchor.
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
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

function closeEditorThroughHandle() {
  window.dispatchEvent(new Event(CLOSE_EDITOR))
}

/** `closeEditor()` stayed pending past its task, then resolved with no Sheet left on screen. */
async function expectCloseEditorWaitedForTheSheet(rested: DOMRect) {
  const status = screen.getByTestId('close-status')
  await waitFor(() => expect(status).toHaveTextContent('pending pending'), WAIT)
  await waitFor(() => expect(status).toHaveTextContent(/^resolved/), WAIT)
  const top = screen.getByTestId('close-dialog-top').textContent
  if (top !== 'none') expect(Number(top)).toBeGreaterThanOrEqual(rested.bottom - 1)
}

const mountedTextRows = () => document.querySelectorAll('[data-testid^="model-row-text-"]').length

// Long enough for a press the section should have dropped to have reached its handler.
const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms))

function scrollParent(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node
    }
  }
  throw new Error('No scrolling ancestor')
}

function expectInside(element: Element, frame: Element): void {
  const inner = element.getBoundingClientRect()
  const outer = frame.getBoundingClientRect()
  expect(inner.top).toBeGreaterThanOrEqual(outer.top - 1)
  expect(inner.bottom).toBeLessThanOrEqual(outer.bottom + 1)
}

// ── Sections and rows ──────────────────────────────────────────────────────

/** A Text row's badges: exactly 🧠 ⚙ 🔧, in that order, each named by its state. */
export const TextRowShowsThreeBadges: Story = {
  beforeEach: seed([SMALL]),
  play: async () => {
    await expandSection('text')
    const badges = within(await findRow('text', 'beta')).getAllByTestId(/^model-badge-/)
    expect(badges.map((badge) => badge.getAttribute('data-testid'))).toEqual(
      TEXT_BADGES.map((capability) => `model-badge-${capability}`),
    )
    expect(badges.map((badge) => badge.getAttribute('aria-label'))).toEqual([
      badgeName('reasoning', 'detected-on'),
      badgeName('structuredOutput', 'unknown'),
      badgeName('toolCalling', 'unknown'),
    ])
  },
}

let badgeWrite = Promise.withResolvers<void>()

/** A second press while the first write runs is dropped; once it settles, a press writes again. */
export const BadgeIgnoresASecondPressWhileItsWriteRuns: Story = {
  args: { handlers: handlers({ changeCapability: fn(() => badgeWrite.promise) }) },
  beforeEach: async () => {
    badgeWrite = Promise.withResolvers<void>()
    await seed([SMALL])()
  },
  play: async ({ args }) => {
    // Presses even a control that disables itself mid-write, so a drop is the section's doing.
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await expandSection('text')
    const badge = within(await findRow('text', 'gamma')).getByTestId('model-badge-reasoning')
    await user.click(badge)
    await waitFor(() => expect(args.handlers.changeCapability).toHaveBeenCalledTimes(1), WAIT)
    expect(args.handlers.changeCapability).toHaveBeenCalledWith('gamma', {
      set: { reasoning: true },
    })
    await user.click(badge)
    await settle()
    expect(args.handlers.changeCapability).toHaveBeenCalledTimes(1)
    badgeWrite.resolve()
    await settle()
    await user.click(badge)
    await waitFor(() => expect(args.handlers.changeCapability).toHaveBeenCalledTimes(2), WAIT)
  },
}

/** lists.md → Virtual list: 340 models mount a window of rows, not all of them. */
export const ViewAllMountsAWindowOfRows: Story = {
  args: { providerId: CATALOG.id },
  beforeEach: seed([CATALOG]),
  play: async () => {
    expect(CATALOG_TEXT.length).toBeGreaterThan(100)
    await expandSection('text')
    await openViewAll(CATALOG_TEXT.length)
    await findRow('text', TOP_ID)
    expect(mountedTextRows()).toBeGreaterThan(0)
    expect(mountedTextRows()).toBeLessThan(60)
  },
}

/** touch.md: at 360 px the id gives way, and every control stays whole and on screen. */
export const NarrowPhoneRowKeepsItsControls: Story = {
  globals: PHONE_360,
  args: { providerId: NARROW.id },
  beforeEach: seed([NARROW]),
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    await expandSection('text')
    const row = await findRow('text', LONGEST_FIXTURE_ID)
    const id = within(row).getByText(LONGEST_FIXTURE_ID)
    await waitFor(() => expect(id.scrollWidth).toBeGreaterThan(id.clientWidth), WAIT)
    const controls = [
      within(row).getByRole('button', { name: favoriteLabel(LONGEST_FIXTURE_ID) }),
      ...within(row).getAllByTestId(/^model-badge-/),
      within(row).getByTestId('model-window-chip'),
      within(row).getByRole('button', { name: removeLabel(LONGEST_FIXTURE_ID) }),
    ]
    expect(controls).toHaveLength(6)
    for (const control of controls) {
      await expect(control).toBeVisible()
      const box = control.getBoundingClientRect()
      expect(box.width).toBeGreaterThan(0)
      expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    }
  },
}

/** R23: `×` on every custom row and no other, in both sections. */
export const RemoveSitsOnCustomRowsOnly: Story = {
  args: { providerId: MIXED.id },
  beforeEach: seed([MIXED]),
  render: (args) => (
    <>
      <SectionHarness {...args} kind="text" />
      <SectionHarness {...args} kind="embedding" />
    </>
  ),
  play: async ({ args }) => {
    await expandSection('text')
    await expandSection('embedding')
    const removeOf = async (kind: ModelSectionKind, modelId: string) =>
      within(await findRow(kind, modelId)).queryByRole('button', { name: removeLabel(modelId) })
    await expect(await removeOf('text', 'custom-chat')).toBeVisible()
    await expect(await removeOf('embedding', 'custom-embed')).toBeVisible()
    expect(await removeOf('text', 'listed-chat')).toBeNull()
    expect(await removeOf('embedding', 'listed-embed')).toBeNull()

    const remove = await removeOf('embedding', 'custom-embed')
    if (remove === null) throw new Error('The custom Embedding row has no remove')
    await userEvent.click(remove)
    await waitFor(
      () => expect(args.handlers.removeCustomId).toHaveBeenCalledWith('custom-embed'),
      WAIT,
    )
  },
}

/** A native card's Embedding section reads `none`: an empty state, no rows, no add. */
export const NativeEmbeddingSectionReadsNone: Story = {
  args: { providerId: NATIVE.id, kind: 'embedding' },
  beforeEach: seed([NATIVE]),
  play: async () => {
    const head = await screen.findByTestId('model-section-embedding-head', {}, WAIT)
    expect(head).toHaveAttribute('aria-label', headLabel('embedding', null))
    await userEvent.click(head)
    await expect(
      await screen.findByText(
        t('settings:providers.models.sections.embeddingUnavailable', {
          type: t('settings:providers.types.anthropic'),
        }),
        {},
        WAIT,
      ),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: ADD.open })).toBeNull()
    expect(screen.queryByTestId('model-row-embedding-voyage-3')).toBeNull()
  },
}

// ── The editor under a changing store and a scrolling list ──────────────────

export const EditorClosesWhenAWipeDropsItsRow: Story = {
  beforeEach: seed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('text')
    await expect(await openEditorOf('alpha')).toBeVisible()
    await seed([SMALL_WIPED])()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: windowTitle('alpha') })).toBeNull(),
      WAIT,
    )
    expect(screen.queryByTestId('model-row-text-alpha')).toBeNull()
    await expect(screen.getByTestId('model-row-text-my-finetune')).toBeVisible()
  },
}

export const EditorClosesWhenARefreshMovesItsRow: Story = {
  beforeEach: seed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('text')
    await expect(await openEditorOf('gamma')).toBeVisible()
    await seed([SMALL_REFRESHED])()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: windowTitle('gamma') })).toBeNull(),
      WAIT,
    )
    await expect(screen.getByTestId('model-row-text-gamma')).toBeVisible()
    await expect(screen.getByTestId('model-row-text-aardvark')).toBeVisible()
  },
}

/** A store change that moves no row (another model's override) leaves the editor open. */
export const EditorStaysWhenItsRowStays: Story = {
  beforeEach: seed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('text')
    const editor = await openEditorOf('gamma')
    await seed([SMALL_OVERRIDDEN])()
    await settle()
    await expect(editor).toBeVisible()
  },
}

export const UserScrollClosesTheEditor: Story = {
  args: { providerId: CATALOG.id },
  beforeEach: seed([CATALOG]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('text')
    await openViewAll(CATALOG_TEXT.length)
    const row = await findRow('text', TOP_ID)
    await expect(await openEditorOf(TOP_ID)).toBeVisible()
    const list = scrollParent(row)
    // Short of the overscan, so the row stays mounted and only the section can close its editor.
    row.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true }))
    list.scrollTop += 40
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: windowTitle(TOP_ID) })).toBeNull(),
      WAIT,
    )
    expect(row).toBeInTheDocument()
  },
}

const WINDOW_INPUT = t('settings:providers.models.window.inputLabel')
const WINDOW_SAVE = t('settings:providers.models.window.save')

/** Opens a phone row's editor Sheet and waits for it to rest; resolves where it rested. */
async function openSettledSheet(
  modelId: string,
): Promise<{ dialog: HTMLElement; rested: DOMRect }> {
  await waitForTier('phone', WAIT)
  await expandSection('text')
  const dialog = await openEditorOf(modelId)
  await waitForSheetSettled(dialog)
  return { dialog, rested: dialog.getBoundingClientRect() }
}

const chipOf = async (modelId: string) =>
  within(await findRow('text', modelId)).getByTestId('model-window-chip')

/** Phone: a Sheet its own Save closed is still leaving, and `closeEditor()` waits it out. */
export const PhoneCloseEditorWaitsForTheSheetASaveClosed: Story = {
  globals: PHONE,
  beforeEach: seed([SMALL]),
  play: async ({ args }) => {
    const { dialog, rested } = await openSettledSheet('alpha')
    await userEvent.type(within(dialog).getByLabelText(WINDOW_INPUT), '8192')
    await userEvent.click(within(dialog).getByRole('button', { name: WINDOW_SAVE }))
    const chip = await chipOf('alpha')
    await waitFor(() => expect(chip).toHaveAttribute('aria-expanded', 'false'), WAIT)
    expect(args.handlers.saveWindow).toHaveBeenCalledWith('alpha', 8192)
    closeEditorThroughHandle()
    await expectCloseEditorWaitedForTheSheet(rested)
  },
}

/** Phone: Escape, like Android back, closes at once and the Sheet leaves; `closeEditor()` waits. */
export const PhoneCloseEditorWaitsForTheSheetEscapeClosed: Story = {
  globals: PHONE,
  beforeEach: seed([SMALL]),
  play: async () => {
    const { rested } = await openSettledSheet('alpha')
    await userEvent.keyboard('{Escape}')
    const chip = await chipOf('alpha')
    await waitFor(() => expect(chip).toHaveAttribute('aria-expanded', 'false'), WAIT)
    closeEditorThroughHandle()
    await expectCloseEditorWaitedForTheSheet(rested)
  },
}

/** Phone: a scrim press starts the Sheet's exit; `closeEditor()` sent during it waits. */
export const PhoneCloseEditorWaitsForTheSheetTheScrimClosed: Story = {
  globals: PHONE,
  beforeEach: seed([SMALL]),
  play: async () => {
    const { dialog, rested } = await openSettledSheet('alpha')
    await pressSheetScrim(screen.getByTestId('revealed'))
    await waitFor(
      () => expect(dialog.getBoundingClientRect().top).toBeGreaterThan(rested.top + 8),
      WAIT,
    )
    closeEditorThroughHandle()
    await expectCloseEditorWaitedForTheSheet(rested)
  },
}

// ── Custom ids ──────────────────────────────────────────────────────────────

let customAdd = Promise.withResolvers<boolean>()

export const AddCustomIgnoresASecondSubmit: Story = {
  args: { handlers: handlers({ addCustomId: fn(() => customAdd.promise) }) },
  beforeEach: async () => {
    customAdd = Promise.withResolvers<boolean>()
    await seed([SMALL])()
  },
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await waitFor(() => expect(input).toHaveFocus(), WAIT)
    await userEvent.type(input, 'new-model')
    await userEvent.keyboard('{Enter}{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(1), WAIT)
    expect(args.handlers.addCustomId).toHaveBeenCalledWith(
      planCustomIdAdd(SMALL, 'text', 'new-model'),
    )
    await settle()
    expect(args.handlers.addCustomId).toHaveBeenCalledTimes(1)
    customAdd.resolve(true)
    await waitFor(() => expect(input).toHaveValue(''), WAIT)
  },
}

/** A failed add keeps the text, and a second submit tries again. */
export const AddCustomKeepsTheTextWhenItFails: Story = {
  args: { handlers: handlers({ addCustomId: fn(async () => false) }) },
  beforeEach: seed([SMALL]),
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, 'new-model{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(1), WAIT)
    await settle()
    expect(input).toHaveValue('new-model')
    await userEvent.type(input, '{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(2), WAIT)
  },
}

/** Once an add lands, the next id adds too. */
export const AddCustomTakesTheNextIdAfterOneLands: Story = {
  args: { handlers: handlers() },
  beforeEach: seed([SMALL]),
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, 'new-model{Enter}')
    await waitFor(() => expect(input).toHaveValue(''), WAIT)
    await userEvent.type(input, 'other-model{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(2), WAIT)
    expect(args.handlers.addCustomId).toHaveBeenLastCalledWith({
      ok: true,
      modelId: 'other-model',
      writes: [{ kind: 'add-custom' }],
    })
  },
}

let rejectedAdd = Promise.withResolvers<boolean>()

/** A handler that rejects reads as a failed add: the text stays and `Add` takes a press again. */
export const AddCustomKeepsTheTextWhenItRejects: Story = {
  args: { handlers: handlers({ addCustomId: fn(() => rejectedAdd.promise) }) },
  beforeEach: async () => {
    rejectedAdd = Promise.withResolvers<boolean>()
    await seed([SMALL])()
  },
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, 'new-model{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(1), WAIT)
    const submit = screen.getByRole('button', { name: ADD.submit })
    expect(submit).toHaveAttribute('aria-disabled', 'true')
    const escaped: unknown[] = []
    const onEscape = (event: PromiseRejectionEvent) => {
      escaped.push(event.reason)
      event.preventDefault()
    }
    window.addEventListener('unhandledrejection', onEscape)
    try {
      rejectedAdd.reject(new Error('The write threw'))
      await waitFor(() => expect(submit).not.toHaveAttribute('aria-disabled'), WAIT)
      expect(input).toHaveValue('new-model')
      await settle()
      expect(escaped).toEqual([])
    } finally {
      window.removeEventListener('unhandledrejection', onEscape)
    }
  },
}

let heldAdd = Promise.withResolvers<boolean>()

/** Text typed while an add runs is the next id: the add landing leaves it in place. */
export const AddCustomKeepsTextTypedWhileItRuns: Story = {
  args: { handlers: handlers({ addCustomId: fn(() => heldAdd.promise) }) },
  beforeEach: async () => {
    heldAdd = Promise.withResolvers<boolean>()
    await seed([SMALL])()
  },
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, 'new-model{Enter}')
    await waitFor(() => expect(args.handlers.addCustomId).toHaveBeenCalledTimes(1), WAIT)
    await userEvent.type(input, '-2')
    expect(input).toHaveValue('new-model-2')
    heldAdd.resolve(true)
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: ADD.submit })).not.toHaveAttribute(
          'aria-disabled',
        ),
      WAIT,
    )
    expect(input).toHaveValue('new-model-2')
  },
}

// hit-slop.ts: the cancel `×`'s side slop of 10 stops short of `Add`, which has none. Native rem
// is 14 px, not 16, so native's 10 dp is over 11 here.
export const AddRowCancelSlopStaysClearOfAdd: Story = {
  globals: PHONE_360,
  beforeEach: seed([SMALL]),
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const submit = (
      await screen.findByRole('button', { name: ADD.submit }, WAIT)
    ).getBoundingClientRect()
    const cancel = screen.getByRole('button', { name: ADD.cancel }).getBoundingClientRect()
    expect(cancel.left - submit.right).toBeGreaterThanOrEqual(12)
  },
}

// touch.md: Android clips a hitSlop to its parent's bounds, so the cancel `×`'s row keeps 44 px.
export const AddRowKeepsThePhoneTouchFloorAtCompact: Story = {
  globals: PHONE_360,
  beforeEach: seed([SMALL]),
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    const cancel = screen.getByRole('button', { name: ADD.cancel })
    let row = cancel.parentElement
    while (row !== null && !row.contains(input)) row = row.parentElement
    if (row === null) throw new Error('No row holds both the input and the cancel')
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  },
}

export const AddCustomRefusesEmptyAndShownIds: Story = {
  args: { handlers: handlers() },
  beforeEach: seed([SMALL]),
  play: async ({ args }) => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, '{Enter}')
    await expect(await screen.findByText(ADD.empty, {}, WAIT)).toBeVisible()
    await userEvent.type(input, ' alpha ')
    expect(screen.queryByText(ADD.empty)).toBeNull()
    await userEvent.type(input, '{Enter}')
    await expect(await screen.findByText(duplicate('alpha'), {}, WAIT)).toBeVisible()
    expect(args.handlers.addCustomId).not.toHaveBeenCalled()
  },
}

/** A search that leaves a few rows sizes the list to them: no inner scroll, no blank below. */
const FEW_QUERY = 'model-02'
const FEW_MATCHES = CATALOG_TEXT.filter((row) => row.id.includes(FEW_QUERY)).length

function listFitsItsRows(density: 'compact' | 'comfortable'): Story {
  return {
    globals: { density },
    args: { providerId: CATALOG.id },
    beforeEach: seed([CATALOG]),
    play: async () => {
      await waitForTier('desktop', WAIT)
      await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), WAIT)
      expect(FEW_MATCHES).toBe(8)
      await expandSection('text')
      await openViewAll(CATALOG_TEXT.length)
      await userEvent.type(await screen.findByRole('textbox', { name: SEARCH }, WAIT), FEW_QUERY)
      await waitFor(() => expect(mountedTextRows()).toBe(FEW_MATCHES), WAIT)
      const list = screen.getByTestId('model-section-text-list')
      const rows = Array.from(list.querySelectorAll('[data-testid^="model-row-text-"]'))
      const lastBottom = Math.max(...rows.map((row) => row.getBoundingClientRect().bottom))
      await waitFor(() => {
        expect(list.scrollHeight).toBeLessThanOrEqual(list.clientHeight)
        expect(Math.abs(list.getBoundingClientRect().bottom - lastBottom)).toBeLessThan(1)
      }, WAIT)
    },
  }
}

export const ViewAllFitsAFewComfortableRows: Story = listFitsItsRows('comfortable')
export const ViewAllFitsAFewCompactRows: Story = listFitsItsRows('compact')

// ── View all ────────────────────────────────────────────────────────────────

const CHIP = {
  reasoning: t('settings:providers.models.sections.chips.reasoning'),
  structured: t('settings:providers.models.sections.chips.structured'),
  favorites: t('settings:providers.models.sections.chips.favoritesOnly'),
}
const NO_RESULTS = t('settings:providers.models.sections.noResults')
const showing = (shown: number, total: number) =>
  t('settings:providers.models.sections.showing', { shown, total })

/** The shown Text rows' ids, in screen order. */
const shownTextIds = () =>
  Array.from(document.querySelectorAll('[data-testid^="model-row-text-"]'), (row) =>
    row.getAttribute('data-testid')?.replace('model-row-text-', ''),
  )

/** `View all` replaces the inline favourites: its list leads with them, and each shows once. */
export const ViewAllShowsTheFavouritesOnce: Story = {
  args: { providerId: FILTERS.id },
  beforeEach: seed([FILTERS]),
  play: async () => {
    await expandSection('text')
    await waitFor(() => expect(shownTextIds()).toEqual(['m-02', 'm-07']), WAIT)
    await openViewAll(12)
    await waitFor(
      () =>
        expect(shownTextIds()).toEqual([
          'm-02',
          'm-07',
          'm-01',
          'm-03',
          'm-04',
          'm-05',
          'm-06',
          'm-08',
          'm-09',
          'm-10',
          'm-11',
          'm-12',
        ]),
      WAIT,
    )
    await expect(screen.getByText(showing(12, 12))).toBeVisible()
  },
}

/** 🧠, ⚙ and ★ each narrow the list, and together; `Showing` counts the rows left. */
export const ViewAllChipsFilterTheList: Story = {
  args: { providerId: FILTERS.id },
  beforeEach: seed([FILTERS]),
  play: async () => {
    await expandSection('text')
    await openViewAll(12)
    const chip = (name: string) => screen.getByRole('button', { name })
    await userEvent.click(chip(CHIP.reasoning))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-01', 'm-03']), WAIT)
    await expect(screen.getByText(showing(2, 12))).toBeVisible()
    await userEvent.click(chip(CHIP.structured))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-03']), WAIT)
    await expect(screen.getByText(showing(1, 12))).toBeVisible()
    await userEvent.click(chip(CHIP.reasoning))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-02', 'm-03']), WAIT)
    await userEvent.click(chip(CHIP.structured))
    await userEvent.click(chip(CHIP.favorites))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-02', 'm-07']), WAIT)
    await expect(screen.getByText(showing(2, 12))).toBeVisible()
  },
}

/** A search that matches nothing reads the no-results line, and `Showing 0 of 12`. */
export const ViewAllSaysWhenNothingMatches: Story = {
  args: { providerId: FILTERS.id },
  beforeEach: seed([FILTERS]),
  play: async () => {
    await expandSection('text')
    await openViewAll(12)
    expect(screen.queryByText(NO_RESULTS)).toBeNull()
    await userEvent.type(await screen.findByRole('textbox', { name: SEARCH }, WAIT), 'zzz')
    await expect(await screen.findByText(NO_RESULTS, {}, WAIT)).toBeVisible()
    expect(shownTextIds()).toEqual([])
    await expect(screen.getByText(showing(0, 12))).toBeVisible()
  },
}

/** `↑ Collapse` brings back the inline favourites; `View all` then opens with no search left. */
export const CollapseRestoresTheInlineFavourites: Story = {
  args: { providerId: FILTERS.id },
  beforeEach: seed([FILTERS]),
  play: async () => {
    await expandSection('text')
    await openViewAll(12)
    await userEvent.type(await screen.findByRole('textbox', { name: SEARCH }, WAIT), 'm-1')
    await waitFor(() => expect(shownTextIds()).toEqual(['m-10', 'm-11', 'm-12']), WAIT)

    await userEvent.click(screen.getByRole('button', { name: COLLAPSE }))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-02', 'm-07']), WAIT)
    expect(screen.queryByRole('textbox', { name: SEARCH })).toBeNull()

    await openViewAll(12)
    await expect(await screen.findByRole('textbox', { name: SEARCH }, WAIT)).toHaveValue('')
    await waitFor(() => expect(shownTextIds()).toHaveLength(12), WAIT)
  },
}

/** Switching to and from `View all` keeps the add row's input: no remount, no refocus. */
export const ViewAllKeepsTheOpenAddRow: Story = {
  args: { providerId: FILTERS.id },
  beforeEach: seed([FILTERS]),
  play: async () => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.type(input, 'draft-id')
    await userEvent.click(screen.getByTestId('revealed'))
    await waitFor(() => expect(input).not.toHaveFocus(), WAIT)

    await openViewAll(12)
    await screen.findByRole('textbox', { name: SEARCH }, WAIT)
    expect(screen.getByRole('textbox', { name: ADD.input })).toBe(input)
    await settle()
    expect(input).not.toHaveFocus()
    expect(input).toHaveValue('draft-id')

    await userEvent.click(screen.getByRole('button', { name: COLLAPSE }))
    await waitFor(() => expect(screen.queryByRole('textbox', { name: SEARCH })).toBeNull(), WAIT)
    expect(screen.getByRole('textbox', { name: ADD.input })).toBe(input)
    await settle()
    expect(input).not.toHaveFocus()
    expect(input).toHaveValue('draft-id')
  },
}

// ── A double press as the rows move ─────────────────────────────────────────

// A section of three, all inline: nothing listed, three custom ids.
const CUSTOMS: ProviderInstance = {
  id: 'prov_customs',
  type: 'openai-compatible',
  displayName: 'Customs',
  apiKey: '',
  endpoint: 'http://localhost:6000/v1',
  favoriteModelIds: [],
  customModelIds: ['my-a', 'my-b', 'my-c'],
}
// A refresh that lists one model ahead of the custom ids, moving every row down one.
const CUSTOMS_REFRESHED: ProviderInstance = {
  ...CUSTOMS,
  cachedModels: [{ id: 'aardvark', listed: true }],
  cachedAt: Date.UTC(2026, 11, 1),
}

/** Rewrites the stored provider, then re-reads the store, as the providers panel's writes do. */
async function rewriteStored(
  providerId: string,
  rewrite: (provider: ProviderInstance) => ProviderInstance,
): Promise<void> {
  const { providers } = appSettingsStore.getAppSettings()
  await seed(
    providers.map((provider) => (provider.id === providerId ? rewrite(provider) : provider)),
  )()
}

/** The row writes as the store sees them: a press moves the rows the way the real write would. */
function writingHandlers(providerId: string): ModelListHandlers {
  return handlers({
    toggleFavorite: fn((modelId: string, favorite: boolean) =>
      rewriteStored(providerId, (provider) => ({
        ...provider,
        favoriteModelIds: favorite
          ? [...provider.favoriteModelIds, modelId]
          : provider.favoriteModelIds.filter((id) => id !== modelId),
      })),
    ),
    // The plays here only set a capability.
    changeCapability: fn((modelId: string, change: CapabilityOverrideChange) =>
      rewriteStored(providerId, (provider) => ({
        ...provider,
        capabilityOverrides: {
          ...provider.capabilityOverrides,
          [modelId]: { ...provider.capabilityOverrides?.[modelId], ...change.set },
        },
      })),
    ),
    removeCustomId: fn((modelId: string) =>
      rewriteStored(providerId, (provider) => ({
        ...provider,
        customModelIds: (provider.customModelIds ?? []).filter((id) => id !== modelId),
      })),
    ),
  })
}

const storedProvider = (providerId: string) =>
  appSettingsStore.getAppSettings().providers.find((provider) => provider.id === providerId)

/**
 * A double-click's two presses at one point: the first on `first`, the second, as soon as `moved`
 * passes, on whichever control the rows have moved under that point. Resolves that control.
 */
async function pressTwiceAsTheRowsMove(
  user: UserEventObject,
  first: HTMLElement,
  moved: () => void,
): Promise<HTMLElement> {
  const { left, top, width, height } = first.getBoundingClientRect()
  await user.click(first)
  await waitFor(moved, { ...WAIT, interval: 5 })
  const under = document
    .elementFromPoint(left + width / 2, top + height / 2)
    ?.closest('[role="button"]')
  if (!(under instanceof HTMLElement)) throw new Error('No control under the first press')
  await user.click(under)
  return under
}

const textRowOf = (control: HTMLElement) =>
  control
    .closest('[data-testid^="model-row-text-"]')
    ?.getAttribute('data-testid')
    ?.replace('model-row-text-', '')

/** The second click of a double-click on `×` lands on the next row's `×`, and is dropped. */
export const DoubleClickOnRemoveTakesOneRow: Story = {
  args: { providerId: CUSTOMS.id, handlers: writingHandlers(CUSTOMS.id) },
  beforeEach: seed([CUSTOMS]),
  play: async ({ args }) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await expandSection('text')
    await waitFor(() => expect(shownTextIds()).toEqual(['my-a', 'my-b', 'my-c']), WAIT)
    const remove = within(await findRow('text', 'my-a')).getByRole('button', {
      name: removeLabel('my-a'),
    })

    const second = await pressTwiceAsTheRowsMove(user, remove, () =>
      expect(shownTextIds()).toEqual(['my-b', 'my-c']),
    )
    expect(textRowOf(second)).toBe('my-b')
    expect(second).toHaveAccessibleName(removeLabel('my-b'))
    await settle()
    expect(args.handlers.removeCustomId).toHaveBeenCalledTimes(1)
    expect(storedProvider(CUSTOMS.id)?.customModelIds).toEqual(['my-b', 'my-c'])

    // Past the window, a press acts again.
    await settle(ROW_SHIFT_QUIET_MS)
    await user.click(second)
    await waitFor(() => expect(storedProvider(CUSTOMS.id)?.customModelIds).toEqual(['my-c']), WAIT)
    expect(args.handlers.removeCustomId).toHaveBeenLastCalledWith('my-b')
  },
}

/** Starring floats the row to the top; the second click lands on the next row's `☆`. */
export const DoubleClickOnTheStarStarsOneModel: Story = {
  args: { providerId: CUSTOMS.id, handlers: writingHandlers(CUSTOMS.id) },
  beforeEach: seed([CUSTOMS]),
  play: async ({ args }) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await expandSection('text')
    await waitFor(() => expect(shownTextIds()).toEqual(['my-a', 'my-b', 'my-c']), WAIT)
    const star = within(await findRow('text', 'my-c')).getByRole('button', {
      name: favoriteLabel('my-c'),
    })

    const second = await pressTwiceAsTheRowsMove(user, star, () =>
      expect(shownTextIds()).toEqual(['my-c', 'my-a', 'my-b']),
    )
    expect(textRowOf(second)).toBe('my-b')
    await settle()
    expect(args.handlers.toggleFavorite).toHaveBeenCalledTimes(1)
    expect(second).toHaveAccessibleName(favoriteLabel('my-b'))
    expect(storedProvider(CUSTOMS.id)?.favoriteModelIds).toEqual(['my-c'])
  },
}

/** Under `🧠`, turning a row's reasoning off filters it out; the next row's `🧠` slides in. */
export const DoubleClickOnABadgeUnderAChipFlipsOneRow: Story = {
  args: { providerId: FILTERS.id, handlers: writingHandlers(FILTERS.id) },
  beforeEach: seed([FILTERS]),
  play: async ({ args }) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await expandSection('text')
    await openViewAll(12)
    await user.click(screen.getByRole('button', { name: CHIP.reasoning }))
    await waitFor(() => expect(shownTextIds()).toEqual(['m-01', 'm-03']), WAIT)
    const badge = within(await findRow('text', 'm-01')).getByTestId('model-badge-reasoning')

    const second = await pressTwiceAsTheRowsMove(user, badge, () =>
      expect(shownTextIds()).toEqual(['m-03']),
    )
    expect(textRowOf(second)).toBe('m-03')
    expect(second).toHaveAttribute('data-testid', 'model-badge-reasoning')
    await settle()
    expect(args.handlers.changeCapability).toHaveBeenCalledTimes(1)
    expect(args.handlers.changeCapability).toHaveBeenCalledWith('m-01', {
      set: { reasoning: false },
    })
    expect(storedProvider(FILTERS.id)?.capabilityOverrides).toEqual({
      'm-01': { reasoning: false },
    })
  },
}

/** Rows a refresh moves, with no write of the section's own behind it, keep every control. */
export const PressAsARefreshLandsActs: Story = {
  args: { providerId: CUSTOMS.id },
  beforeEach: seed([CUSTOMS]),
  play: async ({ args }) => {
    await expandSection('text')
    await waitFor(() => expect(shownTextIds()).toEqual(['my-a', 'my-b', 'my-c']), WAIT)

    await seed([CUSTOMS_REFRESHED])()
    await waitFor(() => expect(shownTextIds()).toEqual(['aardvark', 'my-a', 'my-b', 'my-c']), {
      ...WAIT,
      interval: 5,
    })
    await userEvent.click(screen.getByRole('button', { name: removeLabel('my-b') }))
    await waitFor(() => expect(args.handlers.removeCustomId).toHaveBeenCalledWith('my-b'), WAIT)
  },
}

// ── The handle ──────────────────────────────────────────────────────────────

/** A filter left open would hide the landing's row: the reveal clears it and finds the row. */
export const RevealClearsAFilterThatHidesTheRow: Story = {
  args: { providerId: CATALOG.id, revealId: DEEP_ID },
  beforeEach: seed([CATALOG]),
  play: async () => {
    await expandSection('text')
    await openViewAll(CATALOG_TEXT.length)
    const search = await screen.findByRole('textbox', { name: SEARCH }, WAIT)
    await userEvent.type(search, TOP_ID)
    await waitFor(() => expect(mountedTextRows()).toBe(TOP_MATCHES), WAIT)
    await userEvent.click(screen.getByRole('button', { name: REVEAL }))
    await waitFor(() => expect(screen.getByTestId('revealed')).toHaveTextContent('row'), WAIT)
    expect(search).toHaveValue('')
    const row = screen.getByTestId(`model-row-text-${DEEP_ID}`)
    await expect(row).toBeVisible()
    expectInside(row, scrollParent(row))
  },
}

/** The landing's highlight expands the section and marks the add control until its input focuses. */
export const HighlightLastsUntilTheInputTakesFocus: Story = {
  args: { highlight: true },
  beforeEach: seed([SMALL]),
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: HIGHLIGHT }, WAIT))
    await waitFor(() => expect(screen.getByTestId('revealed')).toHaveTextContent('add'), WAIT)
    expect(screen.getByTestId('model-section-text-head')).toHaveAttribute('aria-expanded', 'true')
    const add = screen.getByTestId('model-section-text-add')
    expect(add).toHaveAttribute('data-highlighted', 'true')
    await userEvent.click(within(add).getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await waitFor(() => expect(input).toHaveFocus(), WAIT)
    await waitFor(
      () =>
        expect(screen.getByTestId('model-section-text-add')).not.toHaveAttribute(
          'data-highlighted',
        ),
      WAIT,
    )
  },
}

/** The highlight also clears when an add row already open takes focus. */
export const HighlightClearsWhenTheOpenInputTakesFocus: Story = {
  args: { highlight: true },
  beforeEach: seed([SMALL]),
  play: async () => {
    await expandSection('text')
    await userEvent.click(screen.getByRole('button', { name: ADD.open }))
    const input = await screen.findByRole('textbox', { name: ADD.input }, WAIT)
    await userEvent.click(screen.getByRole('button', { name: HIGHLIGHT }))
    await waitFor(() => expect(screen.getByTestId('revealed')).toHaveTextContent('add'), WAIT)
    const add = screen.getByTestId('model-section-text-add')
    expect(input).not.toHaveFocus()
    expect(add).toHaveAttribute('data-highlighted', 'true')

    await userEvent.click(input)
    await waitFor(() => expect(input).toHaveFocus(), WAIT)
    await waitFor(() => expect(add).not.toHaveAttribute('data-highlighted'), WAIT)
  },
}

// ── The Providers landings ──────────────────────────────────────────────────

const NO_LINK: SettingsLinkRequest = {
  seq: 0,
  link: { tab: null, request: null },
}
const LANDING_GROUPS: readonly RailGroup<'providers'>[] = [
  {
    id: 'generation',
    header: 'Generation',
    tabs: [{ id: 'providers', label: t('settings:tabs.providers') }],
  },
]

// The play hands the host a landing as the shell's consumed link would, with no press on the page,
// so an outside press can't be what closes an open editor.
const landingDriver: { land: ((landing: ProvidersLanding) => void) | null } = { land: null }

function land(landing: ProvidersLanding): void {
  if (landingDriver.land === null) throw new Error('LandingHost is not mounted')
  landingDriver.land(landing)
}

function renderLandingPanel(_id: 'providers', request: SettingsLinkRequest) {
  return <ProvidersPanel linkRequest={request} active />
}

/** The Providers tab as the route hosts it: one session, the shell's pane, a toaster. */
function LandingHost() {
  const [linkRequest, setLinkRequest] = useState<SettingsLinkRequest>(NO_LINK)
  useEffect(() => {
    landingDriver.land = (landing) =>
      setLinkRequest((current) => ({
        seq: current.seq + 1,
        link: { tab: 'providers', request: landing },
      }))
    return () => {
      landingDriver.land = null
    }
  }, [])
  return (
    <AppSettingsSaveSessionProvider onCommit={async () => {}}>
      <View style={{ height: 720 }}>
        <TierMark />
        <SettingsShell<'providers', SettingsLinkRequest>
          groups={LANDING_GROUPS}
          activeTab="providers"
          onSelectTab={() => {}}
          panelData={linkRequest}
          renderPanel={renderLandingPanel}
        />
      </View>
      <Toaster />
    </AppSettingsSaveSessionProvider>
  )
}

const landingSeed = (providers: ProviderInstance[]) => async () => {
  // Before mount: __reset drops listeners, and a leftover toast would satisfy a later play.
  toastStore.__reset()
  await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
}

function cardHeader(provider: ProviderInstance): string {
  return t('settings:providers.card.headerLabel', {
    name: provider.displayName,
    type: t(`settings:providers.types.${provider.type}`),
  })
}

const cardOf = (provider: ProviderInstance) =>
  screen.findByTestId(`provider-card-${provider.id}`, {}, WAIT)

/** The landing's editor once shown: the Popover fades in after it has measured its anchor. */
async function findShownEditor(modelId: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: windowTitle(modelId) }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

/** `edit=window` on a non-favourite of 340: card, Text, View all, the row in view, its editor. */
export const EditWindowLandingOpensViewAllAndTheEditor: Story = {
  render: () => <LandingHost />,
  beforeEach: landingSeed([CATALOG]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await cardOf(CATALOG)
    const header = within(card).getByRole('button', { name: cardHeader(CATALOG) })
    expect(header).toHaveAttribute('aria-expanded', 'false')

    land({ kind: 'edit-window', providerId: CATALOG.id, modelId: DEEP_ID })

    await findShownEditor(DEEP_ID)
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(within(card).getByTestId('model-section-text-head')).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(within(card).getByRole('button', { name: COLLAPSE })).toBeVisible()
    const row = within(card).getByTestId(`model-row-text-${DEEP_ID}`)
    await expect(row).toBeVisible()
    expectInside(row, scrollParent(row))
    expectInside(row, screen.getByTestId('settings-detail-pane'))
  },
}

/** `highlight=custom-id`: the add control is marked and in view until its input takes focus. */
export const HighlightLandingMarksTheAddControlUntilFocus: Story = {
  render: () => <LandingHost />,
  beforeEach: landingSeed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    land({ kind: 'highlight-custom-id', providerId: SMALL.id })
    const card = await cardOf(SMALL)
    const control = await within(card).findByTestId('model-section-text-add', {}, WAIT)
    await waitFor(() => expect(control).toHaveAttribute('data-highlighted', 'true'), WAIT)
    expectInside(control, screen.getByTestId('settings-detail-pane'))

    await userEvent.click(within(control).getByRole('button', { name: ADD.open }))
    const input = await within(control).findByRole('textbox', { name: ADD.input }, WAIT)
    await waitFor(() => expect(input).toHaveFocus(), WAIT)
    expect(control).not.toHaveAttribute('data-highlighted')
  },
}

/** C3's link while open: the second landing closes the first editor and opens its own. */
export const SecondLandingReplacesTheOpenEditor: Story = {
  render: () => <LandingHost />,
  beforeEach: landingSeed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'alpha' })
    await findShownEditor('alpha')

    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'gamma' })

    await findShownEditor('gamma')
    expect(screen.queryByRole('dialog', { name: windowTitle('alpha') })).toBeNull()
  },
}

// The same on phone: the second Sheet presents only once the first's exit ends, and closing it
// doesn't bring the first back (gorhom restores a Sheet a later one covered).
export const SecondLandingOnPhoneWaitsForTheFirstSheet: Story = {
  globals: PHONE,
  render: () => <LandingHost />,
  beforeEach: landingSeed([SMALL]),
  play: async () => {
    await waitForTier('phone', WAIT)
    const first = { name: windowTitle('alpha') }
    const second = { name: windowTitle('gamma') }
    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'alpha' })
    await expect(await screen.findByRole('dialog', first, WAIT)).toBeVisible()

    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'gamma' })

    // Each poll checks the two never share the screen, until the second is up.
    await waitFor(() => {
      const shown = screen.queryByRole('dialog', second)
      if (shown !== null) expect(screen.queryByRole('dialog', first)).toBeNull()
      expect(shown).not.toBeNull()
    }, WAIT)

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', second)).toBeNull(), WAIT)
    await settle(1000)
    expect(screen.queryByRole('dialog', first)).toBeNull()
  },
}

// A third landing during the first Sheet's exit finds no editor open, and still waits for that exit.
export const ThirdLandingOnPhoneWaitsForTheFirstSheet: Story = {
  globals: PHONE,
  render: () => <LandingHost />,
  beforeEach: landingSeed([SMALL]),
  play: async () => {
    await waitForTier('phone', WAIT)
    const first = { name: windowTitle('alpha') }
    const third = { name: windowTitle('beta') }
    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'alpha' })
    await expect(await screen.findByRole('dialog', first, WAIT)).toBeVisible()

    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'gamma' })
    await settle(50)
    land({ kind: 'edit-window', providerId: SMALL.id, modelId: 'beta' })

    await waitFor(() => {
      const shown = screen.queryByRole('dialog', third)
      if (shown !== null) expect(screen.queryByRole('dialog', first)).toBeNull()
      expect(shown).not.toBeNull()
    }, WAIT)

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', third)).toBeNull(), WAIT)
    await settle(1000)
    expect(screen.queryByRole('dialog', first)).toBeNull()
  },
}

export const LandingOnAGoneProviderToasts: Story = {
  render: () => <LandingHost />,
  beforeEach: landingSeed([SMALL]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const card = await cardOf(SMALL)
    land({ kind: 'edit-window', providerId: 'prov_gone', modelId: 'alpha' })
    await expect(
      await screen.findByText(t('settings:providers.landing.providerGone'), {}, WAIT),
    ).toBeVisible()
    expect(within(card).getByRole('button', { name: cardHeader(SMALL) })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  },
}

// ── The embedding row's editors ────────────────────────────────────────────

// A listed embedding model whose detected rungs the user overrode, and two custom ids no list
// holds, so a probe appends an unlisted entry.
const EMBEDS: ProviderInstance = {
  id: 'prov_embeds',
  type: 'openai-compatible',
  displayName: 'Embeds',
  apiKey: '',
  endpoint: 'http://localhost:7000/v1',
  favoriteModelIds: [],
  cachedModels: [
    {
      id: 'listed-embed',
      listed: true,
      capabilities: {
        embedding: true,
        embeddingDim: 1024,
        matryoshkaSupported: true,
        matryoshkaDims: [256, 512],
      },
    },
  ],
  cachedAt: Date.UTC(2026, 11, 1),
  customModelIds: ['my-a', 'my-b'],
  capabilityOverrides: {
    'listed-embed': { matryoshkaDims: [128] },
    'my-a': { embedding: true, maxInputTokens: 512 },
    'my-b': { embedding: true },
  },
}
const PROBE_NOW = t('settings:providers.matryoshka.probeNow')
const MATRYOSHKA = {
  enable: t('settings:providers.matryoshka.enable'),
  dims: t('settings:providers.matryoshka.dimsLabel'),
  save: t('settings:providers.matryoshka.save'),
  resetToDetected: t('settings:providers.matryoshka.resetToDetected'),
  clear: t('settings:providers.matryoshka.clear'),
}
const INPUT_WINDOW = {
  label: t('settings:providers.inputWindow.label'),
  save: t('settings:providers.inputWindow.save'),
}
const matryoshkaTitle = (model: string) => t('settings:providers.matryoshka.title', { model })
const inputWindowTitle = (model: string) => t('settings:providers.inputWindow.title', { model })

const embeddingRowIds = () =>
  Array.from(document.querySelectorAll('[data-testid^="model-row-embedding-"]')).map((row) =>
    row.getAttribute('data-testid')?.replace('model-row-embedding-', ''),
  )

async function openMatryoshkaOf(modelId: string): Promise<HTMLElement> {
  await userEvent.click(
    within(await findRow('embedding', modelId)).getByTestId('model-matryoshka-badge'),
  )
  const dialog = await screen.findByRole('dialog', { name: matryoshkaTitle(modelId) }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

/** The probe as the store sees it: C2's writer appends the id's unlisted entry with its dim. */
function probingHandlers(providerId: string, dim: number): ModelListHandlers {
  return handlers({
    probeEmbeddingDim: fn(async (modelId: string): Promise<ProviderEmbeddingDimResult> => {
      await rewriteStored(providerId, (provider) => ({
        ...provider,
        cachedModels: [
          ...(provider.cachedModels ?? []),
          { id: modelId, capabilities: { embedding: true, embeddingDim: dim } },
        ],
      }))
      return { ok: true, dim, ms: 3 }
    }),
  })
}

/** `Probe now` on a custom id no list holds: the row keeps its place and the editor stays open. */
export const ProbeNowKeepsItsEditorOpenOnACustomId: Story = {
  args: { providerId: EMBEDS.id, kind: 'embedding', handlers: probingHandlers(EMBEDS.id, 768) },
  beforeEach: seed([EMBEDS]),
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expandSection('embedding')
    const dialog = await openMatryoshkaOf('my-b')
    await userEvent.click(within(dialog).getByRole('button', { name: PROBE_NOW }))
    await expect(
      await within(dialog).findByText('Native dim: 768 (probed)', {}, WAIT),
    ).toBeVisible()
    await expect(args.handlers.probeEmbeddingDim).toHaveBeenCalledTimes(1)
    await expect(args.handlers.probeEmbeddingDim).toHaveBeenCalledWith('my-b')
    await settle()
    await expect(screen.getByRole('dialog', { name: matryoshkaTitle('my-b') })).toBeVisible()
    expect(embeddingRowIds()).toEqual(['listed-embed', 'my-a', 'my-b'])
  },
}

let heldProbe = Promise.withResolvers<ProviderEmbeddingDimResult>()

/** Probes the play settles: a running probe holds its editor open against an outside press. */
function heldProbeHandlers(): ModelListHandlers {
  return handlers({ probeEmbeddingDim: fn(() => heldProbe.promise) })
}

/** One editor at a time: opening the input-window editor closes a Matryoshka editor held open. */
export const OpeningTheWindowEditorClosesTheMatryoshkaEditor: Story = {
  args: { providerId: EMBEDS.id, kind: 'embedding', handlers: heldProbeHandlers() },
  beforeEach: async () => {
    heldProbe = Promise.withResolvers<ProviderEmbeddingDimResult>()
    await seed([EMBEDS])()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('embedding')
    const matryoshka = await openMatryoshkaOf('my-a')
    await userEvent.click(within(matryoshka).getByRole('button', { name: PROBE_NOW }))
    await userEvent.click(
      within(await findRow('embedding', 'my-a')).getByTestId('model-input-window-chip'),
    )
    const inputWindow = await screen.findByRole('dialog', { name: inputWindowTitle('my-a') }, WAIT)
    await waitFor(() => expect(inputWindow).toBeVisible(), WAIT)
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: matryoshkaTitle('my-a') })).toBeNull(),
      WAIT,
    )
    await settle(300)
    expect(screen.getByRole('dialog', { name: inputWindowTitle('my-a') })).toBe(inputWindow)
    await expect(inputWindow).toBeVisible()
    heldProbe.resolve({ ok: false, kind: 'call', message: 'released' })
  },
}

/** The row hands its own id and stored window to its two editors, and each saves under that id. */
export const EmbeddingRowWiresItsEditorsToItsModel: Story = {
  args: { providerId: EMBEDS.id, kind: 'embedding' },
  beforeEach: seed([EMBEDS]),
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expandSection('embedding')
    const chip = within(await findRow('embedding', 'my-a')).getByTestId('model-input-window-chip')
    expect(chip).toHaveAttribute(
      'aria-label',
      t('settings:providers.inputWindow.chipSet', { tokens: 512 }),
    )

    const matryoshka = await openMatryoshkaOf('my-a')
    await userEvent.click(
      within(matryoshka).getByRole('switch', { name: t('settings:providers.matryoshka.enable') }),
    )
    await userEvent.type(
      within(matryoshka).getByLabelText(t('settings:providers.matryoshka.dimsLabel')),
      '256',
    )
    await userEvent.click(
      within(matryoshka).getByRole('button', { name: t('settings:providers.matryoshka.save') }),
    )
    await waitFor(() => expect(args.handlers.writeMatryoshka).toHaveBeenCalledTimes(1), WAIT)
    expect(args.handlers.writeMatryoshka).toHaveBeenCalledWith('my-a', {
      set: { matryoshkaSupported: true, matryoshkaDims: [256] },
    })
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: matryoshkaTitle('my-a') })).toBeNull(),
      WAIT,
    )

    await userEvent.click(chip)
    const inputWindow = await screen.findByRole('dialog', { name: inputWindowTitle('my-a') }, WAIT)
    await waitFor(() => expect(inputWindow).toBeVisible(), WAIT)
    const field = within(inputWindow).getByLabelText(t('settings:providers.inputWindow.label'))
    expect(field).toHaveValue('512')
    await userEvent.clear(field)
    await userEvent.type(field, '1024')
    await userEvent.click(
      within(inputWindow).getByRole('button', { name: t('settings:providers.inputWindow.save') }),
    )
    await waitFor(() => expect(args.handlers.writeInputWindow).toHaveBeenCalledTimes(1), WAIT)
    expect(args.handlers.writeInputWindow).toHaveBeenCalledWith('my-a', 1024)
  },
}

/** The row hands its editor its own detection and override: the user's rungs over detected ones. */
export const EmbeddingRowHandsItsEditorItsMatryoshkaState: Story = {
  args: { providerId: EMBEDS.id, kind: 'embedding' },
  beforeEach: seed([EMBEDS]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('embedding')
    const badge = within(await findRow('embedding', 'listed-embed')).getByTestId(
      'model-matryoshka-badge',
    )
    await expect(badge).toHaveAttribute('aria-label', 'Matryoshka · 128 (set by you)')

    const dialog = await openMatryoshkaOf('listed-embed')
    await expect(within(dialog).getByText('Native dim: 1024 (probed)')).toBeVisible()
    await expect(within(dialog).getByRole('switch', { name: MATRYOSHKA.enable })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(within(dialog).getByLabelText(MATRYOSHKA.dims)).toHaveValue('128')
    await expect(
      within(dialog).getByRole('button', { name: MATRYOSHKA.resetToDetected }),
    ).toBeVisible()
    expect(within(dialog).queryByRole('button', { name: MATRYOSHKA.clear })).toBeNull()
  },
}

// ── The editors and the Providers session ──────────────────────────────────

/** The override writes as the store sees them: the keys set or removed under the model's id. */
function overrideWritingHandlers(providerId: string): ModelListHandlers {
  const write = async (modelId: string, change: CapabilityOverrideChange) => {
    await rewriteStored(providerId, (provider) => {
      const next = { ...provider.capabilityOverrides?.[modelId], ...change.set }
      for (const key of change.remove ?? []) delete next[key]
      return {
        ...provider,
        capabilityOverrides: { ...provider.capabilityOverrides, [modelId]: next },
      }
    })
    return 'ok' as const
  }
  return handlers({
    writeMatryoshka: fn(write),
    writeInputWindow: fn((modelId: string, tokens: number | null) =>
      write(
        modelId,
        tokens === null ? { remove: ['maxInputTokens'] } : { set: { maxInputTokens: tokens } },
      ),
    ),
  })
}

/** The session's dirty fields, as the save bar reads them. */
function SessionDirtyFields() {
  const { dirtyFields } = useAppSettingsSaveSession().snapshot
  return <Text testID="session-dirty-fields">{JSON.stringify(dirtyFields)}</Text>
}

/** The section inside the Providers tab's session, as LandingHost holds the tab, with its bar. */
function SessionHarness(props: HarnessProps) {
  return (
    <AppSettingsSaveSessionProvider onCommit={async () => {}}>
      <SectionHarness {...props} />
      <SessionDirtyFields />
      <AppSettingsSaveBar enabled />
    </AppSettingsSaveSessionProvider>
  )
}

async function expectSessionClean(): Promise<void> {
  await settle()
  await expect(screen.getByTestId('session-dirty-fields')).toHaveTextContent(/^\[\]$/)
  expect(screen.queryByTestId('save-bar')).toBeNull()
}

/** C3: edited or saved, the 🪆 and input-window editors never dirty the Providers session. */
export const EmbeddingEditorsLeaveTheProvidersSessionClean: Story = {
  render: (args) => <SessionHarness {...args} />,
  args: {
    providerId: EMBEDS.id,
    kind: 'embedding',
    handlers: overrideWritingHandlers(EMBEDS.id),
  },
  beforeEach: seed([EMBEDS]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSection('embedding')

    const matryoshka = await openMatryoshkaOf('my-a')
    await userEvent.click(within(matryoshka).getByRole('switch', { name: MATRYOSHKA.enable }))
    await userEvent.type(within(matryoshka).getByLabelText(MATRYOSHKA.dims), '256')
    await expectSessionClean()
    await userEvent.click(within(matryoshka).getByRole('button', { name: MATRYOSHKA.save }))
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: matryoshkaTitle('my-a') })).toBeNull(),
      WAIT,
    )

    await userEvent.click(
      within(await findRow('embedding', 'my-a')).getByTestId('model-input-window-chip'),
    )
    const inputWindow = await screen.findByRole('dialog', { name: inputWindowTitle('my-a') }, WAIT)
    await waitFor(() => expect(inputWindow).toBeVisible(), WAIT)
    const field = within(inputWindow).getByLabelText(INPUT_WINDOW.label)
    await userEvent.clear(field)
    await userEvent.type(field, '1024')
    await expectSessionClean()
    await userEvent.click(within(inputWindow).getByRole('button', { name: INPUT_WINDOW.save }))
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: inputWindowTitle('my-a') })).toBeNull(),
      WAIT,
    )

    expect(storedProvider(EMBEDS.id)?.capabilityOverrides?.['my-a']).toEqual({
      embedding: true,
      maxInputTokens: 1024,
      matryoshkaSupported: true,
      matryoshkaDims: [256],
    })
    await expectSessionClean()
  },
}
