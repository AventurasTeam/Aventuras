import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { expect, fn, mocked, screen, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CapabilityOverrideChange } from '@/lib/actions'
import type { CapabilityOverride, ProviderCapabilities } from '@/lib/db'
import { t } from '@/lib/i18n'

import { InputWindowEditor } from './input-window-editor'
import { MatryoshkaEditor } from './matryoshka-editor'
import { LONGEST_FIXTURE_ID } from './model-fixtures'
import { ModelRow } from './model-row'
import type { ModelRowData, ModelSectionKind } from './model-sections'
import type { RowEditorHandle } from './row-editor'
import type { RowWindow, WindowSecondaryAction } from './window-chip'
import type { WindowWriteOutcome } from './window-editor'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE_360 = { viewport: { value: 'phone360' }, density: 'compact' }
const PHONE_360_REGULAR = { viewport: { value: 'phone360' }, density: 'regular' }
const SETTLE = 'Settle writes'
const OPEN_EDITOR = 'Open the window editor'

const MODEL = 'qwen2.5-coder:32b'
const CUSTOM_MODEL = 'my-finetune:7b'

const DETECTED_WINDOW: RowWindow = { configured: undefined, detected: 65_536 }
const CONFIGURED_WINDOW: RowWindow = { configured: 32_768, detected: undefined }

function rowData(
  id: string,
  patch: {
    custom?: boolean
    favorite?: boolean
    detected?: ProviderCapabilities
    override?: CapabilityOverride
  } = {},
): ModelRowData {
  const { custom = false, favorite = false, detected, override } = patch
  return { id, custom, favorite, detected, override }
}

// The row once a badge write lands: C2's writer sets or removes the key and prunes an empty object.
function withChange(row: ModelRowData, change: CapabilityOverrideChange): ModelRowData {
  const removed = new Set<string>(change.remove ?? [])
  const next = Object.fromEntries(
    Object.entries({ ...row.override, ...change.set }).filter(([key]) => !removed.has(key)),
  ) as CapabilityOverride
  const override = Object.keys(next).length > 0 ? next : undefined
  return { ...row, override }
}

/** The section's slot for an embedding row: the `🪆` badge, then the input-window chip. */
function EmbeddingSlot({ row }: { row: ModelRowData }) {
  return (
    <>
      <MatryoshkaEditor
        modelId={row.id}
        detected={row.detected}
        override={row.override}
        nativeDim={row.detected?.embeddingDim}
        probeDisabledReason={null}
        onProbe={async () => ({ ok: true, dim: 768, ms: 4 })}
        onWrite={async () => 'ok'}
      />
      <InputWindowEditor
        modelId={row.id}
        maxInputTokens={row.override?.maxInputTokens}
        onWrite={async () => 'ok'}
      />
    </>
  )
}

type RowHarnessProps = {
  initial: ModelRowData
  section: ModelSectionKind
  /** Read by a Text row alone. */
  rowWindow: RowWindow
  /** Each write waits for a `Settle writes` press, so a play can press again while it runs. */
  held?: boolean
  onToggleFavorite: () => void
  onBadgeChange: (change: CapabilityOverrideChange) => void
  onRemove: () => void
  onSaveWindow: (tokens: number) => Promise<WindowWriteOutcome>
  onWindowSecondary: (action: WindowSecondaryAction) => Promise<WindowWriteOutcome>
}

/**
 * Holds the row as the store would: a write lands in it once its promise settles. As the section
 * does, it hands `onRemove` to a custom row alone.
 */
function RowHarness({
  initial,
  section,
  rowWindow,
  held = false,
  onToggleFavorite,
  onBadgeChange,
  onRemove,
  onSaveWindow,
  onWindowSecondary,
}: RowHarnessProps) {
  const [row, setRow] = useState(initial)
  const gates = useRef<(() => void)[]>([])
  const editor = useRef<RowEditorHandle>(null)
  const landed = () =>
    held
      ? new Promise<void>((resolve) => {
          gates.current.push(resolve)
        })
      : Promise.resolve()
  const shared = {
    row,
    onToggleFavorite: async () => {
      onToggleFavorite()
      await landed()
      setRow((current) => ({ ...current, favorite: !current.favorite }))
    },
    onRemove: initial.custom
      ? async () => {
          onRemove()
          await landed()
        }
      : undefined,
  }
  return (
    <View className="w-full gap-3">
      {held ? (
        <Pressable
          accessibilityRole="button"
          aria-label={SETTLE}
          onPress={() => {
            for (const open of gates.current.splice(0)) open()
          }}
        >
          <Text>{SETTLE}</Text>
        </Pressable>
      ) : null}
      {section === 'text' ? (
        <Pressable
          accessibilityRole="button"
          aria-label={OPEN_EDITOR}
          onPress={() => editor.current?.open()}
        >
          <Text>{OPEN_EDITOR}</Text>
        </Pressable>
      ) : null}
      {section === 'text' ? (
        <ModelRow
          {...shared}
          section="text"
          rowWindow={rowWindow}
          onBadgeChange={async (change) => {
            onBadgeChange(change)
            await landed()
            setRow((current) => withChange(current, change))
          }}
          onSaveWindow={onSaveWindow}
          onWindowSecondary={onWindowSecondary}
          editorRef={editor}
        />
      ) : (
        <ModelRow {...shared} section="embedding" embeddingSlot={<EmbeddingSlot row={row} />} />
      )}
    </View>
  )
}

const meta: Meta<typeof RowHarness> = {
  title: 'Compounds/AppSettings/ModelRow',
  component: RowHarness,
  parameters: {
    layout: 'padded',
    // A width no built-in key has; an unknown key silently falls back to desktop.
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
  decorators: [
    (Story) => (
      <View className="w-full gap-3">
        <TierMark />
        <Story />
      </View>
    ),
  ],
  args: {
    initial: rowData(MODEL),
    section: 'text',
    rowWindow: DETECTED_WINDOW,
    onToggleFavorite: fn(),
    onBadgeChange: fn(),
    onRemove: fn(),
    onSaveWindow: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
    onWindowSecondary: fn(async (): Promise<WindowWriteOutcome> => 'ok'),
  },
}
export default meta
type Story = StoryObj<typeof RowHarness>

const rowOf = (section: ModelSectionKind, modelId: string) =>
  screen.getByTestId(`model-row-${section}-${modelId}`)
const favoriteName = (model: string) => t('settings:providers.models.row.favorite', { model })
const unfavoriteName = (model: string) => t('settings:providers.models.row.unfavorite', { model })
const removeName = (model: string) => t('settings:providers.models.row.remove', { model })

/**
 * A Text row: three badges by name in order, an undetected flag dashed as unknown, the window chip,
 * the star; a listed id has no `×`.
 */
export const ShowsThreeBadgesInOrder: Story = {
  args: { initial: rowData(MODEL, { detected: { reasoning: false } }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('text', MODEL)
    const badges = within(row).getAllByTestId(/^model-badge-/)
    expect(badges.map((badge) => badge.getAttribute('aria-label'))).toEqual([
      'Reasoning: off',
      'Structured output: unknown',
      'Tool calling: unknown',
    ])
    expect(badges.map((badge) => badge.textContent)).toEqual(['🧠', '⚙', '🔧'])
    await expect(badges[0]).not.toHaveClass('border-dashed')
    await expect(badges[1]).toHaveClass('border-dashed')
    await expect(badges[2]).toHaveClass('border-dashed')
    await expect(
      within(row).getByRole('button', { name: 'Context window: 65,536 tokens, detected' }),
    ).toHaveTextContent('64k')
    await expect(
      within(row).getByRole('button', { name: 'Add qwen2.5-coder:32b to favorites' }),
    ).toHaveTextContent('☆')
    expect(within(row).queryByRole('button', { name: removeName(MODEL) })).toBeNull()
  },
}

/** Every visual state names itself; a stored override, `false` included, carries the mark. */
export const NamesFollowTheVisualState: Story = {
  args: {
    initial: rowData(MODEL, {
      favorite: true,
      detected: { reasoning: true, structuredOutput: true },
      override: { structuredOutput: false, toolCalling: true },
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('text', MODEL)
    const badges = within(row).getAllByTestId(/^model-badge-/)
    expect(badges.map((badge) => badge.getAttribute('aria-label'))).toEqual([
      'Reasoning: detected',
      'Structured output: off, set by you',
      'Tool calling: on, set by you',
    ])
    expect(within(badges[0]!).queryByTestId('badge-mark')).toBeNull()
    expect(within(badges[1]!).queryByTestId('badge-mark')).not.toBeNull()
    expect(within(badges[2]!).queryByTestId('badge-mark')).not.toBeNull()
    await expect(
      within(row).getByRole('button', { name: unfavoriteName(MODEL) }),
    ).toHaveTextContent('★')
  },
}

/** With nothing detected, 🔧 cycles unknown → on → off → unknown, one write per press. */
export const ToolCallingCyclesThroughUnknown: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('text', MODEL)
    await userEvent.click(within(row).getByRole('button', { name: 'Tool calling: unknown' }))
    await userEvent.click(
      await within(row).findByRole('button', { name: 'Tool calling: on, set by you' }, WAIT),
    )
    await userEvent.click(
      await within(row).findByRole('button', { name: 'Tool calling: off, set by you' }, WAIT),
    )
    await within(row).findByRole('button', { name: 'Tool calling: unknown' }, WAIT)
    expect(mocked(args.onBadgeChange).mock.calls).toEqual([
      [{ set: { toolCalling: true } }],
      [{ set: { toolCalling: false } }],
      [{ remove: ['toolCalling'] }],
    ])
  },
}

/** A badge drops a press while its write runs; the next press reads the store the write left. */
export const BadgeIgnoresAPressWhileItsWriteRuns: Story = {
  args: { held: true, initial: rowData(MODEL, { detected: { reasoning: true } }) },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('text', MODEL)
    const reasoning = within(row).getByRole('button', { name: 'Reasoning: detected' })
    await userEvent.click(reasoning)
    await userEvent.click(reasoning)
    await expect(args.onBadgeChange).toHaveBeenCalledTimes(1)
    await expect(args.onBadgeChange).toHaveBeenLastCalledWith({ set: { reasoning: false } })

    // The guard is per badge: another badge's write goes through meanwhile.
    await userEvent.click(within(row).getByRole('button', { name: 'Structured output: unknown' }))
    await expect(args.onBadgeChange).toHaveBeenCalledTimes(2)
    await expect(args.onBadgeChange).toHaveBeenLastCalledWith({ set: { structuredOutput: true } })

    await userEvent.click(screen.getByRole('button', { name: SETTLE }))
    await userEvent.click(
      await within(row).findByRole('button', { name: 'Reasoning: off, set by you' }, WAIT),
    )
    await expect(args.onBadgeChange).toHaveBeenCalledTimes(3)
    await expect(args.onBadgeChange).toHaveBeenLastCalledWith({ remove: ['reasoning'] })
    await userEvent.click(screen.getByRole('button', { name: SETTLE }))
    await within(row).findByRole('button', { name: 'Reasoning: detected' }, WAIT)
  },
}

/** The star drops a press while its write runs, then reads the favourite the write left. */
export const StarIgnoresAPressWhileItsWriteRuns: Story = {
  args: { held: true },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('text', MODEL)
    const star = within(row).getByRole('button', { name: favoriteName(MODEL) })
    await userEvent.click(star)
    await userEvent.click(star)
    await expect(args.onToggleFavorite).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByRole('button', { name: SETTLE }))
    const starred = await within(row).findByRole('button', { name: unfavoriteName(MODEL) }, WAIT)
    await expect(starred).toHaveTextContent('★')
    await userEvent.click(starred)
    await expect(args.onToggleFavorite).toHaveBeenCalledTimes(2)
  },
}

/** `×` on a row handed `onRemove`, as a custom id is; none on a listed one. */
export const RemoveSitsOnCustomRowsOnly: Story = {
  render: (args) => (
    <View className="w-full gap-3">
      <RowHarness {...args} initial={rowData(CUSTOM_MODEL, { custom: true })} />
      <RowHarness {...args} initial={rowData(MODEL)} />
    </View>
  ),
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    expect(
      within(rowOf('text', MODEL)).queryByRole('button', { name: removeName(MODEL) }),
    ).toBeNull()
    const remove = within(rowOf('text', CUSTOM_MODEL)).getByRole('button', {
      name: 'Remove my-finetune:7b',
    })
    await userEvent.click(remove)
    await expect(args.onRemove).toHaveBeenCalledTimes(1)
  },
}

/** `×` drops a press while its write runs; once the write settles, a press removes again. */
export const RemoveIgnoresAPressWhileItsWriteRuns: Story = {
  args: { held: true, initial: rowData(CUSTOM_MODEL, { custom: true }) },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const remove = within(rowOf('text', CUSTOM_MODEL)).getByRole('button', {
      name: 'Remove my-finetune:7b',
    })
    await userEvent.click(remove)
    await userEvent.click(remove)
    await expect(args.onRemove).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByRole('button', { name: SETTLE }))
    await userEvent.click(remove)
    await expect(args.onRemove).toHaveBeenCalledTimes(2)
  },
}

/** Embedding: star, id, `🪆` badge, input-window chip and `×` on one line. */
export const EmbeddingRowShowsTheBadgeAndChipOnOneLine: Story = {
  args: {
    section: 'embedding',
    initial: rowData(CUSTOM_MODEL, {
      custom: true,
      detected: { embedding: true, embeddingDim: 768 },
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const row = rowOf('embedding', CUSTOM_MODEL)
    expect(within(row).queryAllByTestId(/^model-badge-/)).toHaveLength(0)
    expect(within(row).queryByTestId('model-window-chip')).toBeNull()
    const id = within(row).getByText(CUSTOM_MODEL)
    const badge = within(row).getByTestId('model-matryoshka-badge')
    const chip = within(row).getByTestId('model-input-window-chip')
    const star = within(row).getByRole('button', { name: favoriteName(CUSTOM_MODEL) })
    const remove = within(row).getByRole('button', { name: removeName(CUSTOM_MODEL) })
    for (const control of [star, badge, chip, remove]) await expect(control).toBeVisible()
    await expect(badge).toHaveAttribute('aria-label', 'Matryoshka — click to configure')
    await expect(chip).toHaveAttribute('aria-label', 'Input window: unknown')
    expect(badge.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      id.getBoundingClientRect().right,
    )
    expect(chip.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      badge.getBoundingClientRect().right,
    )
    const middle = (element: HTMLElement) => {
      const box = element.getBoundingClientRect()
      return box.top + box.height / 2
    }
    for (const control of [star, badge, chip, remove]) {
      expect(Math.abs(middle(control) - middle(id))).toBeLessThanOrEqual(2)
    }
  },
}

/** At 360 px the id truncates first; the star, the badge, the chip and `×` stay on screen. */
export const NarrowPhoneEmbeddingRowKeepsEveryControl: Story = {
  globals: PHONE_360,
  args: {
    section: 'embedding',
    initial: rowData(LONGEST_FIXTURE_ID, { custom: true, detected: { embedding: true } }),
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    const row = rowOf('embedding', LONGEST_FIXTURE_ID)
    const id = within(row).getByText(LONGEST_FIXTURE_ID)
    await waitFor(() => expect(id.scrollWidth).toBeGreaterThan(id.clientWidth), WAIT)
    const controls = [
      within(row).getByRole('button', { name: favoriteName(LONGEST_FIXTURE_ID) }),
      within(row).getByTestId('model-matryoshka-badge'),
      within(row).getByTestId('model-input-window-chip'),
      within(row).getByRole('button', { name: removeName(LONGEST_FIXTURE_ID) }),
    ]
    for (const control of controls) {
      await expect(control).toBeVisible()
      const box = control.getBoundingClientRect()
      expect(box.width).toBeGreaterThan(0)
      expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    }
    // touch.md: a phone row is at least 44 px, so Android keeps each control's hit slop.
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    // And one line at that floor: a native list gives every row the first row's measured height.
    expect(row.getBoundingClientRect().height).toBeLessThanOrEqual(45)
  },
}

/** `editorRef` is the window editor's handle: a landing opens it with no press on the chip. */
export const EditorRefOpensTheWindowEditor: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(screen.getByRole('button', { name: OPEN_EDITOR }))
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('settings:providers.models.window.title', { model: MODEL }) },
      WAIT,
    )
    await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  },
}

function keepsEveryControlAt(density: 'compact' | 'regular'): Story['play'] {
  return async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), WAIT)
    const row = rowOf('text', LONGEST_FIXTURE_ID)
    const id = within(row).getByText(LONGEST_FIXTURE_ID)
    await waitFor(() => expect(id.scrollWidth).toBeGreaterThan(id.clientWidth), WAIT)
    const controls = [
      within(row).getByRole('button', { name: favoriteName(LONGEST_FIXTURE_ID) }),
      ...within(row).getAllByTestId(/^model-badge-/),
      within(row).getByTestId('model-window-chip'),
      within(row).getByRole('button', { name: removeName(LONGEST_FIXTURE_ID) }),
    ]
    expect(controls).toHaveLength(6)
    for (const control of controls) {
      await expect(control).toBeVisible()
      const box = control.getBoundingClientRect()
      expect(box.width).toBeGreaterThan(0)
      expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    }
    // touch.md: a phone row is at least 44 px, so Android keeps each control's hit slop.
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  }
}

const NARROW_ROW = {
  initial: rowData(LONGEST_FIXTURE_ID, { custom: true }),
  rowWindow: CONFIGURED_WINDOW,
}

/** At 360 px the id truncates first; the star, three badges, the chip and `×` stay on screen. */
export const NarrowPhoneKeepsEveryControl: Story = {
  globals: PHONE_360,
  args: NARROW_ROW,
  play: keepsEveryControlAt('compact'),
}

/** The same at the phone's default density, whose controls are larger. */
export const NarrowPhoneKeepsEveryControlAtRegularDensity: Story = {
  globals: PHONE_360_REGULAR,
  args: NARROW_ROW,
  play: keepsEveryControlAt('regular'),
}

// hit-slop.ts: Android gives overlapping slops to the later sibling, so a tap by the chip's edge
// removes the row. Slops 4 + 10 need a 14 dp gap; native rem is 14 px, not 16, so 16 here.
export const RemoveSlopStaysClearOfTheChip: Story = {
  globals: PHONE_360,
  args: { initial: rowData(CUSTOM_MODEL, { custom: true }) },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    const row = rowOf('text', CUSTOM_MODEL)
    const chip = within(row).getByTestId('model-window-chip').getBoundingClientRect()
    const remove = within(row)
      .getByRole('button', { name: removeName(CUSTOM_MODEL) })
      .getBoundingClientRect()
    expect(remove.left - chip.right).toBeGreaterThanOrEqual(16)
  },
}
