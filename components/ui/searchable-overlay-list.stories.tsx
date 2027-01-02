import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { isMouseBackInert } from '@/hooks/use-inert-mouse-back'
import { useTier } from '@/hooks/use-tier'
import { __withTestUiLanguage } from '@/lib/i18n'
import { blockingOverlaysStore } from '@/lib/stores'

import { Button } from './button'
import { registerImeEscapeGuard } from './ime-escape-guard'
import { SearchableOverlayList, type ScrollRequest, type Section } from './searchable-overlay-list'
import { Text } from './text'

type Country = { name: string; capital: string }

const ALL_SECTIONS: Section<Country>[] = [
  {
    id: 'europe',
    header: 'Europe',
    sticky: true,
    rows: [
      { id: 'fr', data: { name: 'France', capital: 'Paris' } },
      { id: 'de', data: { name: 'Germany', capital: 'Berlin' } },
      { id: 'it', data: { name: 'Italy', capital: 'Rome' } },
      { id: 'es', data: { name: 'Spain', capital: 'Madrid' } },
      { id: 'cz', data: { name: 'Czechia', capital: 'Prague' } },
    ],
  },
  {
    id: 'asia',
    header: 'Asia',
    sticky: true,
    rows: [
      { id: 'jp', data: { name: 'Japan', capital: 'Tokyo' } },
      { id: 'kr', data: { name: 'South Korea', capital: 'Seoul' } },
      { id: 'th', data: { name: 'Thailand', capital: 'Bangkok' } },
      { id: 'in', data: { name: 'India', capital: 'New Delhi' } },
    ],
  },
  {
    id: 'americas',
    header: 'Americas',
    sticky: true,
    rows: [
      { id: 'us', data: { name: 'United States', capital: 'Washington, D.C.' } },
      { id: 'mx', data: { name: 'Mexico', capital: 'Mexico City' } },
      { id: 'br', data: { name: 'Brazil', capital: 'Brasília' } },
      { id: 'ar', data: { name: 'Argentina', capital: 'Buenos Aires' } },
    ],
  },
]

function filterSections(query: string): Section<Country>[] {
  if (!query) return ALL_SECTIONS
  const q = query.toLowerCase()
  return ALL_SECTIONS.map((s) => ({
    ...s,
    rows: s.rows.filter(
      (r) => r.data.name.toLowerCase().includes(q) || r.data.capital.toLowerCase().includes(q),
    ),
  })).filter((s) => s.rows.length > 0)
}

const meta: Meta<typeof SearchableOverlayList> = {
  title: 'Primitives/SearchableOverlayList',
  component: SearchableOverlayList,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof SearchableOverlayList>

function InOverlayDemo({
  withFooter = false,
  empty = false,
  suppressOverlayRegistration,
  escClearsQueryFirst,
}: {
  withFooter?: boolean
  empty?: boolean
  suppressOverlayRegistration?: boolean
  escClearsQueryFirst?: boolean
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Country | null>(null)
  const sections = useMemo(() => (empty ? [] : filterSections(query)), [empty, query])

  return (
    <View className="w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Country>
        searchPlacement="in-overlay"
        ariaLabel="Country picker"
        searchPlaceholder="Search countries…"
        suppressOverlayRegistration={suppressOverlayRegistration}
        escClearsQueryFirst={escClearsQueryFirst}
        sections={sections}
        onQueryChange={setQuery}
        renderTrigger={(p) => (
          <Button {...p}>
            <Text>{picked ? picked.name : 'Pick a country'}</Text>
          </Button>
        )}
        renderRow={(row) => (
          <View className="flex-col">
            <Text size="sm" className="text-fg-primary">
              {row.data.name}
            </Text>
            <Text size="xs" variant="muted">
              {row.data.capital}
            </Text>
          </View>
        )}
        onActivate={(row) => setPicked(row.data)}
        renderFooter={
          withFooter
            ? () => (
                <Text size="xs" variant="muted">
                  Sticky footer slot
                </Text>
              )
            : undefined
        }
      />
      <Text variant="muted" size="xs">
        picked: {picked ? `${picked.name} (${picked.capital})` : 'nothing'}
      </Text>
    </View>
  )
}

function AsTriggerDemo({ escClearsQueryFirst }: { escClearsQueryFirst?: boolean }) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Country | null>(null)
  const sections = useMemo(() => filterSections(query), [query])

  return (
    <View className="w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Country>
        searchPlacement="as-trigger"
        ariaLabel="Country combobox"
        searchPlaceholder="Type a country…"
        valueLabel={picked?.name ?? ''}
        sections={sections}
        onQueryChange={setQuery}
        escClearsQueryFirst={escClearsQueryFirst}
        renderRow={(row) => (
          <View className="flex-col">
            <Text size="sm" className="text-fg-primary">
              {row.data.name}
            </Text>
            <Text size="xs" variant="muted">
              {row.data.capital}
            </Text>
          </View>
        )}
        onActivate={(row) => setPicked(row.data)}
        onClear={() => setPicked(null)}
      />
      <Text variant="muted" size="xs">
        picked: {picked ? `${picked.name} (${picked.capital})` : 'nothing'}
      </Text>
    </View>
  )
}

type Item = { label: string }

const LONG_SECTIONS: Section<Item>[] = [
  {
    id: 'items',
    rows: Array.from({ length: 200 }, (_, i) => ({
      id: `item-${i}`,
      data: { label: `Item ${i}` },
    })),
  },
]
const SCROLL_TARGET_ID = 'item-150'
const SCROLL_TARGET_NAME = 'Item 150'
const SCROLL_TARGET_SELECTED = [SCROLL_TARGET_ID]

function filterLong(query: string): Section<Item>[] {
  if (!query) return LONG_SECTIONS
  return LONG_SECTIONS.map((s) => ({
    ...s,
    rows: s.rows.filter((r) => r.data.label.includes(query)),
  })).filter((s) => s.rows.length > 0)
}

const EXTRA_ROW = { id: 'item-extra', data: { label: 'Item extra' } }

function InitialScrollDemo({ initialScrollRowId }: { initialScrollRowId: string }) {
  const [query, setQuery] = useState('')
  const [withExtraRow, setWithExtraRow] = useState(false)
  const [revision, setRevision] = useState(0)
  const sections = useMemo(() => {
    const filtered = filterLong(query).map((s) => ({ ...s, revision }))
    return withExtraRow ? filtered.map((s) => ({ ...s, rows: [...s.rows, EXTRA_ROW] })) : filtered
  }, [query, withExtraRow, revision])
  const tier = useTier()

  // F2 re-shapes `sections` while open without touching the query or the highlight; F3 hands
  // over the same rows under a new identity, as a host's refresh landing does.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') setWithExtraRow((prev) => !prev)
      else if (e.key === 'F3') setRevision((prev) => prev + 1)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])

  // min-h-screen: the phone Sheet sizes against the story root, else only as tall as the trigger.
  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Item>
        searchPlacement="in-overlay"
        ariaLabel="Item picker"
        searchPlaceholder="Search items…"
        sections={sections}
        onQueryChange={setQuery}
        selectedRowIds={SCROLL_TARGET_SELECTED}
        initialScrollRowId={initialScrollRowId}
        renderTrigger={(p) => (
          <Button {...p}>
            <Text>Pick an item</Text>
          </Button>
        )}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={() => undefined}
      />
      <Text testID="tier" variant="muted" size="xs">
        {tier}
      </Text>
    </View>
  )
}

// Retried because the virtualizer settles over several frames (measured rows shift
// the target's offset); the timeout covers CI running plays several times slower.
async function expectRowCentered(name: string) {
  await waitFor(
    async () => {
      const listbox = screen.getByRole('listbox')
      const row = screen.getByRole('option', { name })
      const box = listbox.getBoundingClientRect()
      const rect = row.getBoundingClientRect()
      const center = (rect.top + rect.bottom) / 2
      await expect(center).toBeGreaterThan(box.top + box.height / 3)
      await expect(center).toBeLessThan(box.top + (2 * box.height) / 3)
    },
    { timeout: 5000 },
  )
}

// The phone Sheet's padding settles over several frames after the row centers; a
// manual scroll before then races the virtualizer's own re-targeting.
async function waitForStableHeight(el: HTMLElement) {
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  await waitFor(
    async () => {
      const before = el.clientHeight
      await nextFrame()
      await nextFrame()
      await expect(el.clientHeight).toBe(before)
    },
    { timeout: 5000 },
  )
}

async function playInitialScroll({ phone }: { phone: boolean }) {
  // A tier-specific render has to land before the trigger is pressed.
  await waitForTier(phone ? 'phone' : 'desktop')
  const trigger = screen.getByRole('button', { name: 'Pick an item' })
  await userEvent.click(trigger)
  await expectRowCentered(SCROLL_TARGET_NAME)

  // Initial scroll is not the keyboard cursor: nothing is highlighted on open.
  const search = screen.getByRole('combobox', { name: 'Item picker' })
  await expect(search).not.toHaveAttribute('aria-activedescendant')
  await expect(screen.getByRole('option', { name: SCROLL_TARGET_NAME })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  // The user scrolls away, then `sections` change: a re-fired initial scroll would drag
  // the list back. A negative check needs a settle window.
  const listbox = screen.getByRole('listbox')
  await waitForStableHeight(listbox)
  listbox.scrollTop = 0
  await waitFor(() => expect(screen.getByRole('option', { name: 'Item 0' })).toBeVisible())
  await userEvent.keyboard('{F2}')
  await new Promise((resolve) => setTimeout(resolve, 300))
  await expect(listbox.scrollTop).toBe(0)
  await expect(screen.queryByRole('option', { name: SCROLL_TARGET_NAME })).toBeNull()

  // Typing still drives the list: "1" keeps the target listed ~60 rows down, but the
  // query's auto-highlight lands on "Item 1" at the top.
  await userEvent.type(search, '1')
  await waitFor(async () => {
    await expect(search).toHaveValue('1')
    await expect(search).toHaveAttribute('aria-activedescendant')
    await expect(screen.getByRole('option', { name: 'Item 1' })).toBeVisible()
    await expect(listbox.scrollTop).toBe(0)
  })

  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))
  await expectRowCentered(SCROLL_TARGET_NAME)
}

export const InitialScrollRow: Story = {
  render: () => <InitialScrollDemo initialScrollRowId={SCROLL_TARGET_ID} />,
  play: () => playInitialScroll({ phone: false }),
}

export const InitialScrollRowPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <InitialScrollDemo initialScrollRowId={SCROLL_TARGET_ID} />,
  play: () => playInitialScroll({ phone: true }),
}

/**
 * searchable-overlay-list.md → Keyboard highlight: the highlighted row scrolls into view on the
 * user's own moves only, not on new `sections` or the highlight re-anchoring after its row left.
 */
export const HighlightScrollFollowsUserMovesOnly: Story = {
  render: () => <InitialScrollDemo initialScrollRowId="item-999" />,
  play: async () => {
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: 'Pick an item' }))
    const listbox = await screen.findByRole('listbox', undefined, LIST_WAIT)
    await waitForStableHeight(listbox)
    await userEvent.keyboard('{F2}')
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Item 0' })).toBeVisible())

    // ↑ with nothing highlighted takes the last row, and the list follows it down.
    await userEvent.keyboard('{ArrowUp}')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Item extra' })).toBeVisible())
    await waitForStableHeight(listbox)
    await new Promise((resolve) => setTimeout(resolve, 300))
    listbox.scrollTop = 2000
    await waitFor(() => expect(listbox.scrollTop).toBe(2000))

    // A negative check needs a settle window.
    await userEvent.keyboard('{F3}')
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(listbox.scrollTop).toBe(2000)

    // Dropping the highlighted row re-anchors the highlight on Item 0, far above the viewport.
    await userEvent.keyboard('{F2}')
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Item extra' })).toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(listbox.scrollTop).toBe(2000)

    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Item 1' })).toBeVisible())
    await expect(listbox.scrollTop).toBeLessThan(2000)

    // A typed query's auto-highlight is the user's move too: "1" keeps ~110 rows, Item 1 first.
    await waitForStableHeight(listbox)
    await new Promise((resolve) => setTimeout(resolve, 300))
    listbox.scrollTop = 2000
    await waitFor(() => expect(listbox.scrollTop).toBe(2000))
    await userEvent.type(screen.getByRole('combobox', { name: 'Item picker' }), '1')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Item 1' })).toBeVisible())
    await expect(listbox.scrollTop).toBeLessThan(2000)
  },
}

export const InitialScrollRowAbsent: Story = {
  render: () => <InitialScrollDemo initialScrollRowId="item-999" />,
  play: async () => {
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: 'Pick an item' }))
    await expect(await screen.findByRole('option', { name: 'Item 0' })).toBeVisible()
    await expect(screen.getByRole('listbox').scrollTop).toBe(0)
  },
}

function AsTriggerInitialScrollDemo() {
  const [query, setQuery] = useState('')
  const sections = useMemo(() => filterLong(query), [query])
  const tier = useTier()

  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Item>
        searchPlacement="as-trigger"
        ariaLabel="Item combobox"
        searchPlaceholder="Type an item…"
        sections={sections}
        onQueryChange={setQuery}
        selectedRowIds={SCROLL_TARGET_SELECTED}
        initialScrollRowId={SCROLL_TARGET_ID}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={() => undefined}
      />
      <Text testID="tier" variant="muted" size="xs">
        {tier}
      </Text>
    </View>
  )
}

// Opening via typing must not arm the initial scroll — "x" matches nothing, so no highlight
// would mask a re-arm; the veto covers that keystroke-open only, not a later focus-open.
export const InitialScrollRowAsTriggerTypingDrops: Story = {
  render: () => <AsTriggerInitialScrollDemo />,
  play: async () => {
    await waitForTier('desktop')
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await expectRowCentered(SCROLL_TARGET_NAME)

    await userEvent.type(input, 'x')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'))

    await userEvent.keyboard('{Backspace}')
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'))
    await expect(await screen.findByRole('option', { name: 'Item 0' })).toBeVisible()
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(screen.getByRole('listbox').scrollTop).toBe(0)
    await expect(screen.queryByRole('option', { name: SCROLL_TARGET_NAME })).toBeNull()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'))
    await expect(input).toHaveValue('')
    await userEvent.tab()
    await waitFor(() => expect(input).not.toHaveFocus())
    await userEvent.click(input)
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'))
    await expectRowCentered(SCROLL_TARGET_NAME)
  },
}

/**
 * searchable-overlay-list.md → Keyboard highlight: ↑ opening a closed combobox highlights the last
 * row, and the list follows it there over the opening's own anchor.
 */
export const ArrowOpenFollowsHighlight: Story = {
  render: () => <AsTriggerInitialScrollDemo />,
  play: async () => {
    await waitForTier('desktop')
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await expectRowCentered(SCROLL_TARGET_NAME)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'))

    await userEvent.keyboard('{ArrowUp}')
    await waitFor(() =>
      expect(input).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-item-199$/)),
    )
    await waitFor(
      async () => {
        const box = screen.getByRole('listbox').getBoundingClientRect()
        const rect = screen.getByRole('option', { name: 'Item 199' }).getBoundingClientRect()
        await expect(rect.top).toBeGreaterThanOrEqual(box.top)
        await expect(rect.bottom).toBeLessThanOrEqual(box.bottom)
      },
      { timeout: 5000 },
    )
  },
}

export const ClosingClearsTheHighlight: Story = {
  render: () => <AsTriggerDemo />,
  play: async () => {
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(input).toHaveAttribute('aria-activedescendant'))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'))
    expect(input).toHaveFocus()

    await userEvent.keyboard('{Enter}')
    await expect(screen.getByText('picked: nothing')).toBeVisible()
  },
}

async function escapeClearsThenCloses(field: HTMLElement, opener: HTMLElement) {
  await userEvent.type(field, 'Fra')
  await waitFor(() => expect(opener).toHaveAttribute('aria-expanded', 'true'))
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(field).toHaveValue(''))
  // Longer than a Popover takes to go, so a close that was coming has landed.
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(opener).toHaveAttribute('aria-expanded', 'true')

  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(opener).toHaveAttribute('aria-expanded', 'false'), LIST_WAIT)
}

async function overlayEscapeClearsThenCloses() {
  const trigger = screen.getByRole('button', { name: 'Pick a country' })
  await userEvent.click(trigger)
  const search = await screen.findByRole('combobox', {}, LIST_WAIT)
  await escapeClearsThenCloses(search, trigger)
}

/** searchable-overlay-list.md → Keyboard: Radix hears Escape first, and leaves this one alone. */
export const EscapeClearsThePopoverListsQueryFirst: Story = {
  render: () => <InOverlayDemo escClearsQueryFirst />,
  play: overlayEscapeClearsThenCloses,
}

export const EscapeClearsThePhoneListsQueryFirst: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <InOverlayDemo escClearsQueryFirst />,
  play: async () => {
    await waitFor(() => expect(window.innerWidth).toBeLessThan(640))
    await overlayEscapeClearsThenCloses()
  },
}

export const EscapeClearsTheInlineListsQueryFirst: Story = {
  render: () => <AsTriggerDemo escClearsQueryFirst />,
  play: async () => {
    const input = screen.getByRole('combobox')
    await escapeClearsThenCloses(input, input)
  },
}

// While an IME composes, its keys are its own: Escape, the arrows and Enter all work its candidates.
async function compositionKeysLeaveTheListAlone(field: HTMLElement, opener: HTMLElement) {
  await waitFor(() => expect(opener).toHaveAttribute('aria-expanded', 'true'))
  const highlighted = field.getAttribute('aria-activedescendant')
  for (const key of ['ArrowDown', 'Enter', 'Escape']) {
    fireEvent.keyDown(field, { key, isComposing: true })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    expect(field.getAttribute('aria-activedescendant')).toBe(highlighted)
  }

  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(opener).toHaveAttribute('aria-expanded', 'false'))
}

export const CompositionKeysLeaveTheInlineListAlone: Story = {
  render: () => <AsTriggerDemo />,
  play: async () => {
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    await compositionKeysLeaveTheListAlone(input, input)
  },
}

/** Radix hears Escape itself, ahead of the search field: the root's guard marks it first. */
export const CompositionKeysLeaveThePopoverListAlone: Story = {
  beforeEach: () => registerImeEscapeGuard(),
  render: () => <InOverlayDemo />,
  play: async () => {
    const trigger = screen.getByRole('button', { name: 'Pick a country' })
    await userEvent.click(trigger)
    const search = await screen.findByRole('combobox')
    await waitFor(() => expect(search).toHaveFocus())
    await compositionKeysLeaveTheListAlone(search, trigger)
  },
}

type Action = { label: string }

const ACTION_SECTIONS: Section<Action>[] = [
  {
    id: 'actions',
    rows: [
      { id: 'plain', data: { label: 'Plain action' } },
      { id: 'opens-sheet', opensSheet: true, data: { label: 'Opens a sheet' } },
    ],
  },
]

const plainActivated = fn()
const sheetActivated = fn()

// Controlled, as the Actions menu is: its shortcut opens the list without the substrate's setOpen.
function OpensSheetDemo() {
  const [open, setOpen] = useState(false)
  const tier = useTier()
  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Action>
        searchPlacement="in-overlay"
        open={open}
        onOpenChange={setOpen}
        ariaLabel="Action list"
        searchPlaceholder="Search actions…"
        sections={ACTION_SECTIONS}
        onQueryChange={() => undefined}
        renderTrigger={(p) => (
          <Button {...p}>
            <Text>Open actions</Text>
          </Button>
        )}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={(row) => (row.id === 'opens-sheet' ? sheetActivated() : plainActivated())}
      />
      <Button onPress={() => setOpen(true)}>
        <Text>Reopen from code</Text>
      </Button>
      <Text testID="tier" variant="muted" size="xs">
        {tier}
      </Text>
    </View>
  )
}

const LIST_WAIT = { timeout: 5000 }
const EXIT_HEAD_START_MS = 80

const listGone = () => waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), LIST_WAIT)

/** Phone: a row that opens its own Sheet runs after this one's exit; a reopen first drops it. */
export const OpensSheetWaitsForExit: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <OpensSheetDemo />,
  play: async () => {
    plainActivated.mockClear()
    sheetActivated.mockClear()
    await waitFor(() => expect(screen.getByTestId('tier')).toHaveTextContent('phone'))
    const trigger = screen.getByRole('button', { name: 'Open actions' })

    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Plain action' }, LIST_WAIT))
    expect(plainActivated).toHaveBeenCalledTimes(1)
    await listGone()

    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Opens a sheet' }, LIST_WAIT))
    expect(sheetActivated).not.toHaveBeenCalled()
    // The exit animation outlasts this wait: the row follows the exit, not the press.
    await new Promise((resolve) => setTimeout(resolve, EXIT_HEAD_START_MS))
    expect(sheetActivated).not.toHaveBeenCalled()
    await waitFor(() => expect(sheetActivated).toHaveBeenCalledTimes(1), LIST_WAIT)
    await listGone()

    // The dismiss that would release the held row can still fire after the reopen.
    sheetActivated.mockClear()
    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Opens a sheet' }, LIST_WAIT))
    await userEvent.click(screen.getByRole('button', { name: 'Reopen from code' }))
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), LIST_WAIT)
    await listGone()
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sheetActivated).not.toHaveBeenCalled()
  },
}

/** Desktop: the Popover has no exit to wait out, so the same row runs at once. */
export const OpensSheetActsAtOnceOffPhone: Story = {
  render: () => <OpensSheetDemo />,
  play: async () => {
    sheetActivated.mockClear()
    await waitFor(() => expect(screen.getByTestId('tier')).toHaveTextContent('desktop'))
    await userEvent.click(screen.getByRole('button', { name: 'Open actions' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Opens a sheet' }, LIST_WAIT))
    expect(sheetActivated).toHaveBeenCalledTimes(1)
  },
}

export const Default: Story = { render: () => <InOverlayDemo /> }
export const AsTrigger: Story = { render: () => <AsTriggerDemo /> }
export const WithStickyFooter: Story = { render: () => <InOverlayDemo withFooter /> }

/** searchable-overlay-list.md → Structure & ARIA: the search input holds focus; Tab never lands on a row. */
export const TabSkipsRows: Story = {
  render: () => <InOverlayDemo />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Pick a country' }))
    const search = await screen.findByRole('combobox')
    await waitFor(() => expect(search).toHaveFocus())
    await screen.findByRole('option', { name: /France/ })
    await userEvent.tab()
    expect(document.activeElement?.closest('[role="option"]')).toBeNull()
  },
}

async function holdsTheMouseBackWhileOpen() {
  expect(isMouseBackInert()).toBe(false)
  const trigger = screen.getByRole('button', { name: 'Pick a country' })
  await userEvent.click(trigger)
  await screen.findByRole('option', { name: /France/ }, LIST_WAIT)
  await waitFor(() => expect(isMouseBackInert()).toBe(true))
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), LIST_WAIT)
  await waitFor(() => expect(isMouseBackInert()).toBe(false))
}

function UnregisteredDemo() {
  return (
    <View>
      <InOverlayDemo suppressOverlayRegistration />
      <TierMark />
    </View>
  )
}

/**
 * A list that registers no overlay, as the Actions menu's doesn't, still holds the mouse's Back
 * (principles.md → Stack-aware Return).
 */
export const HoldsTheMouseBackWhileOpen: Story = {
  render: () => <UnregisteredDemo />,
  play: async () => {
    await waitForTier('desktop')
    await holdsTheMouseBackWhileOpen()
  },
}
export const HoldsTheMouseBackWhileOpenPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <UnregisteredDemo />,
  play: async () => {
    await waitForTier('phone')
    await holdsTheMouseBackWhileOpen()
  },
}

/** Neither side holds the whole list here: it is capped to the room, 8 px short of the window. */
export const KeepsClearOfTheWindowEdge: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen items-end justify-center">
      <TierMark />
      <InOverlayDemo />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop')
    const trigger = screen.getByRole('button', { name: 'Pick a country' })
    await userEvent.click(trigger)
    const list = await screen.findByRole('dialog', { name: 'Country picker' })
    await screen.findByRole('option', { name: /France/ })
    await waitFor(() => {
      const box = list.getBoundingClientRect()
      expect(window.innerWidth - box.right).toBeCloseTo(8, 0)
      expect(box.top).toBeGreaterThanOrEqual(8)
      expect(window.innerHeight - box.bottom).toBeGreaterThanOrEqual(8)
      // Room enough on one side for a list worth scrolling, still 4 px off the trigger.
      expect(box.height).toBeGreaterThan(300)
      const at = trigger.getBoundingClientRect()
      expect(Math.max(box.top - at.bottom, at.top - box.bottom)).toBeCloseTo(4, 0)
    }, LIST_WAIT)
  },
}

/**
 * Low on the screen the list opens upwards. A search cuts it to a row, which moves it under the
 * trigger; cleared, it takes the larger room again, as at the opening.
 */
export const KeepsItsRoomOnceASearchIsCleared: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen items-center justify-end pb-44">
      <TierMark />
      <InOverlayDemo />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop')
    const trigger = screen.getByRole('button', { name: 'Pick a country' })
    await userEvent.click(trigger)
    const list = await screen.findByRole('dialog', { name: 'Country picker' })
    await screen.findByRole('option', { name: /France/ })
    const opensUpwards = () => {
      const box = list.getBoundingClientRect()
      const at = trigger.getBoundingClientRect()
      expect(at.top - box.bottom).toBeCloseTo(4, 0)
      expect(box.height).toBeCloseTo(480, 0)
    }
    await waitFor(opensUpwards, LIST_WAIT)

    const search = screen.getByRole('combobox')
    await userEvent.type(search, 'fra')
    await waitFor(() => {
      const box = list.getBoundingClientRect()
      expect(box.top - trigger.getBoundingClientRect().bottom).toBeCloseTo(4, 0)
    }, LIST_WAIT)

    await userEvent.clear(search)
    await waitFor(opensUpwards, LIST_WAIT)
  },
}

/** With no `renderEmpty`, the list's own empty state reads in the UI language. */
export const DefaultEmptyInAppliedLanguage: Story = {
  render: () => <InOverlayDemo empty />,
  beforeEach: () =>
    __withTestUiLanguage('de', {
      common: {
        searchableList: { noItems: 'Keine Einträge.', noMatches: 'Nichts für „{{query}}“.' },
      },
    }),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Pick a country' }))
    expect(await screen.findByText('Keine Einträge.')).toBeInTheDocument()
    await userEvent.type(await screen.findByRole('combobox'), 'zz')
    expect(await screen.findByText('Nichts für „zz“.')).toBeInTheDocument()
  },
}

/** The search's clear button is named in the UI language. */
export const ClearSearchInAppliedLanguage: Story = {
  render: () => <InOverlayDemo />,
  beforeEach: () =>
    __withTestUiLanguage('de', { common: { searchableList: { clearSearch: 'Suche leeren' } } }),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Pick a country' }))
    const search = await screen.findByRole('combobox')
    await userEvent.type(search, 'fr')
    await userEvent.click(await screen.findByRole('button', { name: 'Suche leeren' }))
    await waitFor(() => expect(search).toHaveValue(''))
  },
}

const FAR_SECTIONS: Section<Item>[] = Array.from({ length: 6 }, (_, s) => ({
  id: `group-${s}`,
  header: `Group ${s}`,
  sticky: true,
  rows: Array.from({ length: 15 }, (_, r) => ({
    id: `group-${s}-row-${r}`,
    data: { label: `Group ${s} row ${r}` },
  })),
})).concat([{ id: 'group-empty', header: 'Group empty', sticky: true, rows: [] }])
const FAR_SECTION = { id: 'group-3', header: 'Group 3', firstRow: 'Group 3 row 0' }

// F2 group 3, F3 resend same key, F4 absent section, F5 header-only section. Capture-phase
// listeners keep search focus and the overlay open.
function ScrollRequestDemo() {
  const [request, setRequest] = useState<ScrollRequest | undefined>(undefined)
  const tier = useTier()
  useEffect(() => {
    const ask = (sectionId: string) => (prev: ScrollRequest | undefined) => ({
      sectionId,
      key: (prev?.key ?? 0) + 1,
    })
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') setRequest(ask(FAR_SECTION.id))
      else if (e.key === 'F3') setRequest((prev) => (prev === undefined ? prev : { ...prev }))
      else if (e.key === 'F4') setRequest(ask('group-absent'))
      else if (e.key === 'F5') setRequest(ask('group-empty'))
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Item>
        searchPlacement="in-overlay"
        ariaLabel="Group picker"
        searchPlaceholder="Search groups…"
        sections={FAR_SECTIONS}
        onQueryChange={() => undefined}
        scrollRequest={request}
        renderTrigger={(p) => (
          <Button {...p}>
            <Text>Pick from a group</Text>
          </Button>
        )}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={() => undefined}
      />
      <Text testID="tier" variant="muted" size="xs">
        {tier}
      </Text>
    </View>
  )
}

function headerSlot(header: string): HTMLElement {
  const slot = screen.getByText(header).closest<HTMLElement>('[data-index]')
  if (slot === null) throw new Error(`No list slot holds the header ${header}`)
  return slot
}

// Retried: the virtualizer re-targets while rows measure, and CI runs plays several times slower.
async function expectSectionAtTop(header: string, firstRow: string) {
  await waitFor(
    async () => {
      const box = screen.getByRole('listbox').getBoundingClientRect()
      const head = headerSlot(header).getBoundingClientRect()
      const row = screen.getByRole('option', { name: firstRow }).getBoundingClientRect()
      await expect(Math.abs(head.top - box.top)).toBeLessThanOrEqual(1)
      await expect(row.top).toBeGreaterThanOrEqual(head.bottom - 1)
      await expect(row.bottom).toBeLessThanOrEqual(box.bottom + 1)
    },
    { timeout: 5000 },
  )
}

async function playScrollRequest({ phone }: { phone: boolean }) {
  await waitForTier(phone ? 'phone' : 'desktop')
  const trigger = screen.getByRole('button', { name: 'Pick from a group' })
  await userEvent.click(trigger)
  const listbox = await screen.findByRole('listbox', undefined, LIST_WAIT)
  await waitForStableHeight(listbox)
  await expect(listbox.scrollTop).toBe(0)

  await userEvent.keyboard('{F2}')
  await expectSectionAtTop(FAR_SECTION.header, FAR_SECTION.firstRow)

  // The request it already applied, resent with the same key, moves nothing.
  await waitForStableHeight(listbox)
  listbox.scrollTop = 0
  await waitFor(() => expect(screen.getByRole('option', { name: 'Group 0 row 0' })).toBeVisible())
  await userEvent.keyboard('{F3}')
  await new Promise((resolve) => setTimeout(resolve, 300))
  await expect(listbox.scrollTop).toBe(0)

  // One made while the list is closed is dropped, and the next open doesn't replay it.
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
  await listGone()
  await userEvent.keyboard('{F2}')
  await userEvent.click(trigger)
  const reopened = await screen.findByRole('listbox', undefined, LIST_WAIT)
  await waitForStableHeight(reopened)
  await new Promise((resolve) => setTimeout(resolve, 300))
  await expect(reopened.scrollTop).toBe(0)
}

/** A scroll request pins its section's header at the top with the first row right below it. */
export const ScrollRequestPinsSectionToTop: Story = {
  render: () => <ScrollRequestDemo />,
  play: () => playScrollRequest({ phone: false }),
}

export const ScrollRequestPinsSectionToTopPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <ScrollRequestDemo />,
  play: () => playScrollRequest({ phone: true }),
}

/** A request for a section the list doesn't render leaves the list where it was. */
export const ScrollRequestForAbsentSectionStays: Story = {
  render: () => <ScrollRequestDemo />,
  play: async () => {
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: 'Pick from a group' }))
    const listbox = await screen.findByRole('listbox', undefined, LIST_WAIT)
    await waitForStableHeight(listbox)
    listbox.scrollTop = 120
    await waitFor(() => expect(listbox.scrollTop).toBe(120))
    await userEvent.keyboard('{F4}')
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(listbox.scrollTop).toBe(120)
  },
}

/** A section that draws only its header has no row to land on, so naming it scrolls nothing. */
export const ScrollRequestForHeaderOnlySectionStays: Story = {
  render: () => <ScrollRequestDemo />,
  play: async () => {
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: 'Pick from a group' }))
    const listbox = await screen.findByRole('listbox', undefined, LIST_WAIT)
    await waitForStableHeight(listbox)
    listbox.scrollTop = 120
    await waitFor(() => expect(listbox.scrollTop).toBe(120))
    await userEvent.keyboard('{F5}')
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(listbox.scrollTop).toBe(120)
  },
}

const NODE_HEADER_SECTIONS: Section<Item>[] = [
  {
    id: 'fruit',
    header: <Text size="xs">Fruit · 2</Text>,
    headerLabel: 'Fruit (2)',
    rows: [
      { id: 'apple', data: { label: 'Apple' } },
      { id: 'pear', data: { label: 'Pear' } },
    ],
  },
  { id: 'veg', rows: [{ id: 'leek', data: { label: 'Leek' } }] },
]

function NodeHeaderDemo() {
  return (
    <View className="w-80 flex-col items-stretch gap-3 p-8">
      <SearchableOverlayList<Item>
        searchPlacement="in-overlay"
        ariaLabel="Produce picker"
        searchPlaceholder="Search produce…"
        sections={NODE_HEADER_SECTIONS}
        onQueryChange={() => undefined}
        renderTrigger={(p) => (
          <Button {...p}>
            <Text>Pick produce</Text>
          </Button>
        )}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={() => undefined}
      />
    </View>
  )
}

/** searchable-overlay-list.md → Structure & ARIA: a node header names its group through `headerLabel`. */
export const NodeHeaderNamesItsGroup: Story = {
  render: () => <NodeHeaderDemo />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Pick produce' }))
    const fruit = await screen.findByRole('group', { name: 'Fruit (2)' }, LIST_WAIT)
    await expect(within(fruit).getByRole('option', { name: 'Apple' })).toBeInTheDocument()
    // A section with no header gets no group.
    const leek = await screen.findByRole('option', { name: 'Leek' })
    await expect(leek.closest('[role="group"]')).toBeNull()
  },
}

const centeredPicked = fn<(label: string) => void>()

// Opened from code, as a host mounted at the app's root is: the list has no trigger here.
function CenteredDemo({ escClearsQueryFirst }: { escClearsQueryFirst?: boolean }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const sections = useMemo(() => filterLong(query), [query])
  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <TierMark />
      <Button onPress={() => setOpen(true)}>
        <Text>Open from code</Text>
      </Button>
      <SearchableOverlayList<Item>
        searchPlacement="in-overlay"
        centered
        open={open}
        onOpenChange={setOpen}
        ariaLabel="Item picker"
        searchPlaceholder="Search items…"
        escClearsQueryFirst={escClearsQueryFirst}
        sections={sections}
        onQueryChange={setQuery}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={(row) => centeredPicked(row.data.label)}
      />
    </View>
  )
}

const centeredOpener = () => screen.getByRole('button', { name: 'Open from code' })

async function openCentered(): Promise<{ dialog: HTMLElement; search: HTMLElement }> {
  await userEvent.click(centeredOpener())
  const dialog = await screen.findByRole('dialog', { name: 'Item picker' }, LIST_WAIT)
  const search = within(dialog).getByRole('combobox', { name: 'Item picker' })
  await waitFor(() => expect(search).toHaveFocus(), LIST_WAIT)
  return { dialog, search }
}

/** searchable-overlay-list.md → Per-tier dispatch: with `centered` the list is a titled Dialog. */
export const CenteredOpensATitledDialog: Story = {
  render: () => <CenteredDemo />,
  play: async () => {
    await waitForTier('desktop')
    expect(blockingOverlaysStore.getState().open.size).toBe(0)
    const { dialog, search } = await openCentered()
    // Neither the popover nor the Sheet draws its name.
    // The Dialog fades in from transparent.
    await waitFor(() => expect(within(dialog).getByText('Item picker')).toBeVisible(), LIST_WAIT)
    // One, not two: the Dialog registers itself.
    await waitFor(() => expect(blockingOverlaysStore.getState().open.size).toBe(1))

    const listbox = within(dialog).getByRole('listbox')
    await waitForStableHeight(listbox)
    const box = dialog.getBoundingClientRect()
    expect(box.height).toBeLessThanOrEqual(Math.min(480, window.innerHeight * 0.9) + 1)
    expect(listbox.clientHeight).toBeGreaterThan(200)
    // A list left at its full length would pass every check against its own box.
    expect(listbox.scrollHeight).toBeGreaterThan(listbox.clientHeight)
    expect(listbox.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom)
    const searchTop = search.getBoundingClientRect().top
    // Inside the retry: rows measure as they come into view, and the list grows under the scroll.
    await waitFor(() => {
      listbox.scrollTop = listbox.scrollHeight
      const last = screen.getByRole('option', { name: 'Item 199' }).getBoundingClientRect()
      expect(last.bottom).toBeLessThanOrEqual(listbox.getBoundingClientRect().bottom + 1)
    }, LIST_WAIT)
    expect(search.getBoundingClientRect().top).toBeCloseTo(searchTop, 0)

    // The field holds still while the results narrow and come back.
    await userEvent.type(search, '199')
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1), LIST_WAIT)
    expect(search.getBoundingClientRect().top).toBeCloseTo(searchTop, 0)
    await userEvent.clear(search)
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1), LIST_WAIT)
    expect(search.getBoundingClientRect().top).toBeCloseTo(searchTop, 0)

    await userEvent.keyboard('{Escape}')
    await listGone()
    await waitFor(() => expect(centeredOpener()).toHaveFocus())
    expect(blockingOverlaysStore.getState().open.size).toBe(0)
  },
}

export const CenteredPicksFromTheKeyboard: Story = {
  render: () => <CenteredDemo />,
  play: async () => {
    centeredPicked.mockClear()
    await waitForTier('desktop')
    const { search } = await openCentered()
    // "15" keeps Item 15, 115 and 150 to 159, with the first highlighted.
    await userEvent.type(search, '15')
    await waitFor(() =>
      expect(search).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-item-15$/)),
    )
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(centeredPicked.mock.calls).toEqual([['Item 115']]))
    await listGone()
  },
}

/** searchable-overlay-list.md → Keyboard highlight: Radix hears Escape first here as well. */
export const EscapeClearsTheCenteredListsQueryFirst: Story = {
  render: () => <CenteredDemo escClearsQueryFirst />,
  play: async () => {
    await waitForTier('desktop')
    const { search } = await openCentered()
    await userEvent.type(search, '15')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(search).toHaveValue(''))
    // Longer than the Dialog takes to go, so a close that was coming has landed.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.getByRole('dialog', { name: 'Item picker' })).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await listGone()
  },
}

// F2 lands every row, as a late read does; F3 leaves a short list.
function LateRowsDemo() {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  const [query, setQuery] = useState('')
  const sections = useMemo(
    () =>
      filterLong(query)
        .map((section) => ({ ...section, rows: section.rows.slice(0, count) }))
        .filter((section) => section.rows.length > 0),
    [query, count],
  )
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') setCount(200)
      else if (e.key === 'F3') setCount(3)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])
  return (
    <View className="min-h-screen w-80 flex-col items-stretch gap-3 p-8">
      <TierMark />
      <Button onPress={() => setOpen(true)}>
        <Text>Open from code</Text>
      </Button>
      <SearchableOverlayList<Item>
        searchPlacement="in-overlay"
        centered
        open={open}
        onOpenChange={setOpen}
        ariaLabel="Item picker"
        searchPlaceholder="Search items…"
        sections={sections}
        onQueryChange={setQuery}
        renderRow={(row) => <Text size="sm">{row.data.label}</Text>}
        onActivate={(row) => centeredPicked(row.data.label)}
      />
    </View>
  )
}

const heightOf = (element: HTMLElement) => element.getBoundingClientRect().height

/** searchable-overlay-list.md → Per-tier dispatch: it keeps its tallest height until it closes. */
export const CenteredKeepsItsTallestHeightUntilItCloses: Story = {
  render: () => <LateRowsDemo />,
  play: async () => {
    await waitForTier('desktop')
    const { dialog, search } = await openCentered()
    await waitForStableHeight(dialog)
    const loading = heightOf(dialog)
    expect(loading).toBeLessThan(250)

    await userEvent.keyboard('{F2}')
    await waitFor(() => expect(heightOf(dialog)).toBeGreaterThan(400), LIST_WAIT)
    await waitForStableHeight(dialog)
    const tall = heightOf(dialog)
    const searchTop = search.getBoundingClientRect().top
    await userEvent.type(search, 'zzz')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(search.getBoundingClientRect().top).toBeCloseTo(searchTop, 0)
    expect(heightOf(dialog)).toBeCloseTo(tall, 0)
    await userEvent.clear(search)
    await screen.findByRole('listbox', undefined, LIST_WAIT)
    expect(search.getBoundingClientRect().top).toBeCloseTo(searchTop, 0)

    await userEvent.keyboard('{Escape}')
    await listGone()
    await userEvent.keyboard('{F3}')
    const reopened = await openCentered()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(3), LIST_WAIT)
    await waitForStableHeight(reopened.dialog)
    expect(heightOf(reopened.dialog)).toBeLessThan(300)
  },
}

export const CenteredCapsTheHeightItKept: Story = {
  render: () => <CenteredDemo />,
  play: async () => {
    // Storybook's own page can't resize the window.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser === null) return
    const { innerWidth, innerHeight } = window
    await waitForTier('desktop')
    const { dialog, search } = await openCentered()
    await waitForStableHeight(dialog)
    const tall = heightOf(dialog)
    await userEvent.type(search, '199')
    const row = await screen.findByRole('option', { name: 'Item 199' })

    try {
      await browser.page.viewport(innerWidth, 360)
      await waitFor(() => expect(heightOf(dialog)).toBeLessThanOrEqual(360 * 0.9 + 1), LIST_WAIT)
      const box = dialog.getBoundingClientRect()
      expect(box.top).toBeGreaterThanOrEqual(0)
      expect(box.bottom).toBeLessThanOrEqual(360)
      expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top)
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom)
      const listbox = within(dialog).getByRole('listbox')
      expect(listbox.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom)
    } finally {
      await browser.page.viewport(innerWidth, innerHeight)
    }
    // The cap held it down without taking the height it keeps.
    await waitFor(() => expect(heightOf(dialog)).toBeCloseTo(tall, 0), LIST_WAIT)
  },
}

export const CenteredIsTheSheetOnPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <CenteredDemo />,
  play: async () => {
    centeredPicked.mockClear()
    await waitForTier('phone')
    const { dialog } = await openCentered()
    // The Dialog alone draws its title.
    expect(within(dialog).queryByText('Item picker')).toBeNull()
    await waitFor(() => expect(blockingOverlaysStore.getState().open.size).toBe(1))
    await userEvent.click(await screen.findByRole('option', { name: 'Item 0' }, LIST_WAIT))
    expect(centeredPicked.mock.calls).toEqual([['Item 0']])
    await listGone()
  },
}

// No ThemeMatrix story — content portals to document body / Sheet, escaping per-row
// `dataSet={{theme}}` scope. Use the Storybook toolbar's global theme switcher.
