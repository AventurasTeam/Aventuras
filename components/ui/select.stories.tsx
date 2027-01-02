// Select stories — Default · Variants · Sizes · States · ThemeMatrix
// (partial). ThemeMatrix is intentionally partial per the
// portal-skip rule in docs/ui/components.md → Storybook story
// conventions: the dropdown render mode portals its open content
// to document.body, escaping per-row dataSet scoping. Theme
// verification for the dropdown branch happens via the toolbar
// global theme switcher (web) or `<ThemePicker />` on the dev page
// (native). Segment and radio render modes stay inline so they ARE
// covered in ThemeMatrix below.
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, viewportSettled, waitForTier } from '@/hooks/tier-probe'
import { themes } from '@/lib/themes'

import { Button } from './button'
import { Chip } from './chip'
import { Select, type SelectOption } from './select'
import { Text } from './text'

const meta: Meta<typeof Select> = {
  title: 'Primitives/Select',
  component: Select,
  parameters: {
    layout: 'centered',
    viewport: {
      options: {
        phone360: {
          name: 'Phone 360',
          styles: { width: '360px', height: '640px' },
          type: 'mobile',
        },
      },
    },
  },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof Select>

const PHONE_360 = { viewport: { value: 'phone360' } }

const SHORT_OPTIONS: SelectOption[] = [
  { value: 'one', label: 'One' },
  { value: 'two', label: 'Two' },
  { value: 'three', label: 'Three' },
]

const numbered = (length: number): SelectOption[] =>
  Array.from({ length }, (_, i) => ({ value: `opt-${i + 1}`, label: `Option ${i + 1}` }))

const LONG_OPTIONS: SelectOption[] = numbered(8)

const RADIO_OPTIONS: SelectOption[] = [
  {
    value: 'collaborate',
    label: 'Collaborate',
    description: 'Co-author entries with the AI; suggestions surface inline.',
  },
  {
    value: 'review',
    label: 'Review',
    description: 'AI drafts; you accept, edit, or reject before commit.',
  },
  {
    value: 'narrate',
    label: 'Narrate',
    description: 'AI narrates the world; you respond as the protagonist.',
  },
]

function Stateful({
  initial,
  ...rest
}: {
  initial: string
  options: SelectOption[]
  mode?: ComponentProps<typeof Select>['mode']
  size?: ComponentProps<typeof Select>['size']
  placeholder?: string
  disabled?: boolean
  className?: string
  label?: string
  renderTrigger?: ComponentProps<typeof Select>['renderTrigger']
}) {
  const [value, setValue] = useState(initial)
  return <Select {...rest} value={value} onValueChange={setValue} />
}

export const Default: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial="two" options={SHORT_OPTIONS} />
    </View>
  ),
}

// Labels can carry user data, so a wrapped one must grow the row rather than clip.
export const SegmentWrapsALongLabel: Story = {
  render: () => (
    <View className="p-4" style={{ width: 240 }}>
      <Stateful
        initial="merge"
        mode="segment"
        label="Resolution"
        options={[
          { value: 'merge', label: 'Merge into one' },
          { value: 'rename', label: 'Rename one' },
          { value: 'keep', label: 'Keep as distinct' },
        ]}
      />
    </View>
  ),
  play: async () => {
    const group = screen.getByRole('radiogroup', { name: 'Resolution' })
    const groupBox = group.getBoundingClientRect()
    for (const name of ['Merge into one', 'Rename one', 'Keep as distinct']) {
      const text = within(group).getByText(name).getBoundingClientRect()
      expect(text.top).toBeGreaterThanOrEqual(groupBox.top)
      expect(text.bottom).toBeLessThanOrEqual(groupBox.bottom)
    }
  },
}

const NAME_OPTIONS: SelectOption[] = [
  { value: 'short', label: 'The Tower' },
  {
    value: 'long',
    label: 'The winter the river froze and nobody came down from the high pastures',
  },
]

/** Unbounded, a trigger is as wide as its value, and a long value is cut at the line's end. */
export const BareTriggerFitsItsLine: Story = {
  render: () => (
    <View className="gap-4 p-4" style={{ width: 360 }}>
      {NAME_OPTIONS.map(({ value }) => (
        <View key={value} testID={`line-${value}`} className="flex-row">
          <Stateful initial={value} mode="dropdown" label={value} options={NAME_OPTIONS} />
        </View>
      ))}
    </View>
  ),
  play: async () => {
    const box = (element: Element) => element.getBoundingClientRect()
    const trigger = (name: string) => screen.getByRole('button', { name })
    const text = (name: string, label: string) => within(trigger(name)).getByText(label)

    const short = text('short', NAME_OPTIONS[0]!.label)
    expect(short.scrollWidth).toBeLessThanOrEqual(short.clientWidth)
    expect(box(trigger('short')).width).toBeLessThan(box(trigger('long')).width)

    const long = text('long', NAME_OPTIONS[1]!.label)
    expect(box(trigger('long')).right).toBeLessThanOrEqual(
      box(screen.getByTestId('line-long')).right,
    )
    expect(long.scrollWidth).toBeGreaterThan(long.clientWidth)
  },
}

const SCOPE_OPTIONS: SelectOption[] = [
  { value: 'branch', label: 'This branch' },
  { value: 'all', label: 'All branches' },
]

/** `xs` is level with a toolbar's chips; any other size keeps the form row's floor. */
export const SegmentSizes: Story = {
  render: () => (
    <View className="flex-row items-center gap-2 p-4">
      <Chip>Chip</Chip>
      <Stateful initial="branch" mode="segment" size="xs" label="Scope" options={SCOPE_OPTIONS} />
      <Stateful initial="branch" mode="segment" size="sm" label="Small" options={SCOPE_OPTIONS} />
      <Stateful initial="branch" mode="segment" label="Default" options={SCOPE_OPTIONS} />
    </View>
  ),
  play: async () => {
    const group = (name: string) => screen.getByRole('radiogroup', { name })
    const heightOf = (element: Element) => element.getBoundingClientRect().height
    const chip = heightOf(screen.getByText('Chip').parentElement!)

    expect(heightOf(group('Scope'))).toBe(chip)
    expect(group('Small')).toHaveClass('min-h-control-md')
    expect(heightOf(group('Small'))).toBe(heightOf(group('Default')))
    expect(heightOf(group('Default'))).toBeGreaterThan(chip)

    // Equal cells at the content's width would wrap the longer label.
    const [short, long] = ['This branch', 'All branches'].map((label) =>
      heightOf(within(group('Scope')).getByText(label)),
    )
    expect(short).toBe(20)
    expect(long).toBe(20)
    // On native a cell that grows takes the toolbar's whole line. Web draws both alike.
    for (const cell of within(group('Scope')).getAllByRole('radio'))
      expect(getComputedStyle(cell).flexGrow).toBe('0')
  },
}

/** On phone every size takes a finger, however small the density: `xs` by hit slop, level with a chip. */
export const PhoneTouchFloor: Story = {
  globals: { viewport: { value: 'phone390' }, density: 'compact' },
  render: () => (
    <View className="gap-3 p-4">
      <TierMark />
      <View className="flex-row flex-wrap items-center gap-2">
        <Chip>Chip</Chip>
        <Stateful initial="one" mode="dropdown" size="xs" label="xs" options={SHORT_OPTIONS} />
        <Stateful initial="branch" mode="segment" size="xs" label="Scope" options={SCOPE_OPTIONS} />
      </View>
      <Stateful initial="one" mode="dropdown" size="sm" label="sm" options={SHORT_OPTIONS} />
      <Stateful initial="one" mode="dropdown" label="md" options={SHORT_OPTIONS} />
      <Stateful initial="one" mode="segment" label="Segment" options={SHORT_OPTIONS} />
      <Stateful initial="one" mode="radio" label="Radio" options={SHORT_OPTIONS} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone')
    const box = (element: Element) => element.getBoundingClientRect()
    const middle = (element: Element) => box(element).top + box(element).height / 2
    const trigger = (name: string) => screen.getByRole('button', { name })
    const group = (name: string) => screen.getByRole('radiogroup', { name })
    const cells = (name: string) => within(group(name)).getAllByRole('radio')
    const chip = screen.getByText('Chip').parentElement!

    await waitFor(() => expect(box(chip).height).toBe(32))
    expect(box(trigger('xs')).height).toBe(32)
    expect(box(group('Scope')).height).toBe(32)
    for (const control of [trigger('sm'), trigger('md'), ...cells('Segment'), ...cells('Radio')])
      expect(box(control).height).toBeGreaterThanOrEqual(44)

    for (const [i, { label }] of SHORT_OPTIONS.entries()) {
      const row = cells('Radio')[i]!
      expect(middle(within(row).getByText(label))).toBeCloseTo(middle(row), 0)
      expect(middle(row.firstElementChild!)).toBeCloseTo(middle(row), 0)
    }
  },
}

/** The list takes the room beside its trigger: eight rows need no scroll, forty stop at the edge. */
export const DropdownTakesTheRoomThereIs: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="w-72 gap-4 p-4">
      <Stateful initial="opt-1" mode="dropdown" label="Eight" options={LONG_OPTIONS} />
      <Stateful initial="opt-1" mode="dropdown" label="Forty" options={numbered(40)} />
    </View>
  ),
  play: async () => {
    const open = async (name: string) => {
      await userEvent.click(screen.getByRole('button', { name }))
      const list = await screen.findByRole('listbox')
      await waitFor(() => expect(list).toBeVisible())
      return { list, rows: list.querySelector('[data-radix-select-viewport]')! }
    }
    const box = (element: Element) => element.getBoundingClientRect()

    const eight = await open('Eight')
    expect(eight.rows.scrollHeight).toBeLessThanOrEqual(eight.rows.clientHeight)
    for (const option of within(eight.list).getAllByRole('option')) {
      expect(box(option).top).toBeGreaterThanOrEqual(box(eight.list).top)
      expect(box(option).bottom).toBeLessThanOrEqual(box(eight.list).bottom)
    }
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())

    const forty = await open('Forty')
    expect(forty.rows.scrollHeight).toBeGreaterThan(forty.rows.clientHeight)
    expect(box(forty.list).top).toBeGreaterThanOrEqual(0)
    expect(box(forty.list).bottom).toBeLessThanOrEqual(window.innerHeight)
  },
}

const openList = async (name: string) => {
  const trigger = screen.getByRole('button', { name })
  await userEvent.click(trigger)
  const list = await screen.findByRole('listbox')
  await waitFor(() => expect(list).toBeVisible())
  return { trigger: trigger.getBoundingClientRect(), list }
}
const closeList = async () => {
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
}
/** Each row's text, which must lie inside the list, and the list inside the window. */
const textBoxesOf = (list: HTMLElement, options: SelectOption[]) => {
  const outer = list.getBoundingClientRect()
  expect(outer.left).toBeGreaterThanOrEqual(0)
  expect(outer.right).toBeLessThanOrEqual(window.innerWidth)
  return options.map(({ label }) => {
    const text = within(list).getByText(label)
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
    const box = text.getBoundingClientRect()
    expect(box.right).toBeLessThanOrEqual(outer.right)
    return box
  })
}

/** A space typed within an option's name goes on with the search, and scrolls nothing past it. */
export const ASpaceInTheSearchScrollsNothing: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="w-72 p-4">
      <Stateful
        initial="opt-1"
        mode="dropdown"
        label="Place"
        options={[
          ...numbered(20),
          { value: 'amsterdam', label: 'New Amsterdam' },
          { value: 'york', label: 'New York' },
          ...numbered(40).slice(20),
        ]}
      />
    </View>
  ),
  play: async () => {
    const { list } = await openList('Place')
    const option = (name: string) => within(list).getByRole('option', { name })
    await userEvent.keyboard('new')
    await waitFor(() => expect(option('New Amsterdam')).toHaveFocus())
    // Only a real key scrolls, and only one nothing prevented.
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    option('New Amsterdam').dispatchEvent(space)
    expect(space.defaultPrevented).toBe(true)
    await userEvent.keyboard('y')
    await waitFor(() => expect(option('New York')).toHaveFocus())
    await closeList()
  },
}

const SORT_OPTIONS: SelectOption[] = [
  { value: 'size', label: 'Size' },
  { value: 'skipped', label: 'Skipped for budget' },
]
const WORDY_OPTIONS: SelectOption[] = [
  { value: 'size', label: 'Size' },
  ...NAME_OPTIONS,
  { value: 'word', label: 'A'.repeat(80) },
]

/** A narrow trigger's list is as wide as its rows ask, at either edge of a phone-sized window. */
export const NarrowTriggerKeepsItsRowsWhole: Story = {
  parameters: { layout: 'fullscreen' },
  globals: PHONE_360,
  render: () => (
    <View className="gap-4 p-3" style={{ height: 620 }}>
      <View className="w-28">
        <Stateful initial="size" mode="dropdown" label="Left" options={SORT_OPTIONS} />
      </View>
      <View className="w-28">
        <Stateful initial="size" mode="dropdown" label="Wordy" options={WORDY_OPTIONS} />
      </View>
      <Stateful initial="size" mode="dropdown" label="Wide" options={SORT_OPTIONS} />
      <View className="ml-auto mt-auto w-28">
        <Stateful initial="size" mode="dropdown" label="Corner" options={SORT_OPTIONS} />
      </View>
    </View>
  ),
  play: async () => {
    await viewportSettled()
    for (const name of ['Left', 'Corner']) {
      const { trigger, list } = await openList(name)
      expect(list.getBoundingClientRect().width).toBeGreaterThan(trigger.width)
      const [size, skipped] = textBoxesOf(list, SORT_OPTIONS)
      expect(skipped!.height).toBe(size!.height)
      await closeList()
    }

    // A label the window can't hold wraps, one long word included.
    const wordy = await openList('Wordy')
    const [line, , name, word] = textBoxesOf(wordy.list, WORDY_OPTIONS)
    expect(name!.height).toBeGreaterThan(line!.height)
    expect(word!.height).toBeGreaterThan(line!.height)
    await closeList()

    const wide = await openList('Wide')
    expect(wide.list.getBoundingClientRect().width).toBeCloseTo(wide.trigger.width, 0)
  },
}

/** In a wide window a long label wraps at 24rem, and a trigger past that keeps its own width. */
export const LongRowsWrapAtAReadableWidth: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="items-start gap-4 p-4">
      <View className="w-28">
        <Stateful initial="size" mode="dropdown" label="Narrow" options={WORDY_OPTIONS} />
      </View>
      <View style={{ width: 600 }}>
        <Stateful initial="size" mode="dropdown" label="Wide" options={WORDY_OPTIONS} />
      </View>
    </View>
  ),
  play: async () => {
    await viewportSettled()
    const narrow = await openList('Narrow')
    expect(narrow.list.getBoundingClientRect().width).toBeCloseTo(384, 0)
    textBoxesOf(narrow.list, WORDY_OPTIONS)
    await closeList()

    const wide = await openList('Wide')
    expect(wide.list.getBoundingClientRect().width).toBeCloseTo(600, 0)
    textBoxesOf(wide.list, WORDY_OPTIONS)
  },
}

export const Variants: Story = {
  render: () => (
    <View className="flex-col gap-6 p-4">
      <View className="flex-col gap-2">
        <Text variant="muted" size="xs">
          segment (cardinality ≤ 3 / ≤ 2 on phone)
        </Text>
        <Stateful initial="two" mode="segment" options={SHORT_OPTIONS} />
      </View>
      <View className="flex-col gap-2">
        <Text variant="muted" size="xs">
          radio (any option carries a description)
        </Text>
        <Stateful initial="collaborate" mode="radio" options={RADIO_OPTIONS} />
      </View>
      <View className="w-72 flex-col gap-2">
        <Text variant="muted" size="xs">
          dropdown (≥ 4 options or `mode=&quot;dropdown&quot;` explicit)
        </Text>
        <Stateful initial="opt-1" mode="dropdown" options={LONG_OPTIONS} />
      </View>
    </View>
  ),
}

export const States: Story = {
  render: () => (
    <View className="flex-col gap-4 p-4">
      <View className="flex-col gap-2">
        <Text variant="muted" size="xs">
          empty (no value yet)
        </Text>
        <View className="w-72">
          <Stateful initial="" mode="dropdown" options={LONG_OPTIONS} placeholder="Pick one…" />
        </View>
      </View>
      <View className="flex-col gap-2">
        <Text variant="muted" size="xs">
          disabled (whole control)
        </Text>
        <View className="w-72">
          <Stateful initial="opt-1" mode="dropdown" options={LONG_OPTIONS} disabled />
        </View>
      </View>
      <View className="flex-col gap-2">
        <Text variant="muted" size="xs">
          per-option disabled (segment)
        </Text>
        <Stateful
          initial="one"
          mode="segment"
          options={[
            { value: 'one', label: 'One' },
            { value: 'two', label: 'Two', disabled: true },
            { value: 'three', label: 'Three' },
          ]}
        />
      </View>
    </View>
  ),
}

// Without `label` every branch falls back to naming itself by its own current
// value, so the control an assistive-tech user hears renames itself on every
// pick. One assertion per branch: each render mode carries its own
// `aria-label`, and nothing downstream pins them.
/** A pick the parent never commits leaves the trigger on its muted placeholder, still controlled. */
export const EmptyDropdownStaysControlled: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Select
        mode="dropdown"
        label="Add agent"
        placeholder="Pick one…"
        value={undefined}
        options={SHORT_OPTIONS}
        onValueChange={() => {}}
      />
    </View>
  ),
  play: async () => {
    const warn = spyOn(console, 'warn')
    const trigger = await screen.findByRole('button', { name: 'Add agent' })
    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Two' }))
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())

    expect(trigger).toHaveTextContent('Pick one…')
    expect(screen.getByText('Pick one…')).toHaveClass('text-fg-muted')
    expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/uncontrolled to controlled/))
    warn.mockRestore()
  },
}

function Clearable({
  mode,
  options,
  label,
}: {
  mode: 'segment' | 'radio'
  options: SelectOption[]
  label: string
}) {
  const [value, setValue] = useState<string | undefined>(undefined)
  return (
    <View className="flex-col gap-2">
      <Select mode={mode} label={label} options={options} value={value} onValueChange={setValue} />
      <Button variant="secondary" size="sm" onPress={() => setValue(undefined)}>
        <Text>{`Clear ${label}`}</Text>
      </Button>
    </View>
  )
}

/** A segment or radio group handed `undefined` around a pick shows nothing picked and stays controlled. */
export const RadioBranchesStayControlledWhenCleared: Story = {
  render: () => (
    <View className="w-96 flex-col gap-6 p-4">
      <Clearable mode="segment" options={SHORT_OPTIONS} label="Segment field" />
      <Clearable mode="radio" options={RADIO_OPTIONS} label="Radio field" />
    </View>
  ),
  play: async () => {
    const warn = spyOn(console, 'warn')
    const error = spyOn(console, 'error')
    try {
      for (const [label, pick] of [
        ['Segment field', /^Two/],
        ['Radio field', /^Review/],
      ] as const) {
        const group = await screen.findByRole('radiogroup', { name: label })
        const checked = () =>
          within(group)
            .getAllByRole('radio')
            .filter((radio) => radio.getAttribute('aria-checked') === 'true')
        expect(checked()).toEqual([])

        await userEvent.click(within(group).getByRole('radio', { name: pick }))
        await waitFor(() =>
          expect(within(group).getByRole('radio', { name: pick })).toHaveAttribute(
            'aria-checked',
            'true',
          ),
        )
        await userEvent.click(screen.getByRole('button', { name: `Clear ${label}` }))
        await waitFor(() => expect(checked()).toEqual([]))
      }
      const text = (call: unknown[]) => String(call[0])
      expect(warn.mock.calls.map(text).filter((m) => /controlled/.test(m))).toEqual([])
      expect(error.mock.calls.map(text).filter((m) => /controlled/.test(m))).toEqual([])
    } finally {
      warn.mockRestore()
      error.mockRestore()
    }
  },
}

const DESCRIBED_OPTIONS: SelectOption[] = [
  { value: 'brief', label: 'Brief', description: 'A few lines.' },
  { value: 'even', label: 'Even', description: 'About a page.' },
  { value: 'long', label: 'Long', description: 'As much as it takes.' },
]
const DESCRIBED_CELLS = [
  ['Brief', 'A few lines.'],
  ['Even', 'About a page.'],
  ['Long', 'As much as it takes.'],
] as const

/** Both lines of every cell in cells of one width, the picked one's in the accent's own text colour. */
function expectTwoLines(group: HTMLElement, picked: number): void {
  const cells = within(group).getAllByRole('radio')
  expect(cells).toHaveLength(3)
  // Past the divider, the 1 px left border of every cell but the first.
  const widths = cells.map((cell) => cell.getBoundingClientRect().width - cell.clientLeft)
  for (const width of widths) expect(width).toBeCloseTo(widths[0]!, 0)
  for (const [i, [label, line]] of DESCRIBED_CELLS.entries()) {
    const cell = cells[i]!
    expect(cell).toHaveAccessibleName(`${label} ${line}`)
    expect(cell).toHaveAttribute('aria-checked', String(i === picked))
    const top = within(cell).getByText(label)
    const under = within(cell).getByText(line)
    expect(under).toBeVisible()
    expect(under.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      top.getBoundingClientRect().bottom,
    )
    expect(getComputedStyle(cell).padding).toBe('10px 12px')
    expect(getComputedStyle(cell).gap).toBe('2px')
    expect(getComputedStyle(top).fontWeight).toBe('500')
    expect(getComputedStyle(under).fontWeight).toBe('400')
    expect(getComputedStyle(top).fontSize).toBe('14px')
    expect(getComputedStyle(under).fontSize).toBe('12px')
    const [over, below] = [getComputedStyle(top).color, getComputedStyle(under).color]
    if (i === picked) {
      expect(below).toBe(over)
      expect(getComputedStyle(under).opacity).toBe('0.8')
    } else {
      expect(below).not.toBe(over)
      expect(getComputedStyle(under).opacity).toBe('1')
    }
  }
}

/** A caller that asks for `segment` gets an option's description as its cell's second line. */
export const SegmentWithDescriptions: Story = {
  render: () => (
    <View className="p-4" style={{ width: 400 }}>
      <Stateful initial="brief" mode="segment" label="Length" options={DESCRIBED_OPTIONS} />
    </View>
  ),
  play: async () => {
    const group = screen.getByRole('radiogroup', { name: 'Length' })
    const cell = (label: string) =>
      within(group).getByRole('radio', { name: new RegExp(`^${label}`) })
    expectTwoLines(group, 0)

    await userEvent.click(within(group).getByText('About a page.'))
    await waitFor(() => expectTwoLines(group, 1))

    expect(cell('Even')).toHaveFocus()
    // Radix picks as the focus lands, and only while the arrow is still down.
    await userEvent.keyboard('{ArrowRight>}')
    await waitFor(() => expectTwoLines(group, 2))
    await userEvent.keyboard('{/ArrowRight}{ArrowLeft>}')
    await waitFor(() => expectTwoLines(group, 1))
    await userEvent.keyboard('{/ArrowLeft}')
  },
}

const heldPick = fn()

export const SegmentWithDescriptionsDisabled: Story = {
  render: () => (
    <View className="p-4" style={{ width: 400 }}>
      <Select
        mode="segment"
        label="Length"
        options={DESCRIBED_OPTIONS}
        value="brief"
        onValueChange={heldPick}
        disabled
        disabledReason="A turn is running"
      />
    </View>
  ),
  play: async () => {
    const group = screen.getByRole('radiogroup', { name: 'Length' })
    expect(group.closest('[title]')).toHaveAttribute('title', 'A turn is running')
    const cells = within(group).getAllByRole('radio')
    for (const [i, [, line]] of DESCRIBED_CELLS.entries()) {
      expect(within(cells[i]!).getByText(line)).toBeVisible()
      expect(cells[i]).toHaveAttribute('aria-disabled', 'true')
      expect(getComputedStyle(cells[i]!).opacity).toBe('0.5')
    }
    await fireEvent.click(cells[1]!)
    expect(heldPick).not.toHaveBeenCalled()
  },
}

/** An option with no description draws its label alone, beside one that has one too. */
export const SegmentWithoutDescriptions: Story = {
  render: () => (
    <View className="items-start gap-4 p-4">
      <Stateful initial="one" mode="segment" label="Bare" options={SHORT_OPTIONS} />
      <Stateful initial="one" mode="segment" size="xs" label="Dense" options={SHORT_OPTIONS} />
      <Stateful
        initial="one"
        mode="segment"
        label="Mixed"
        options={[DESCRIBED_OPTIONS[0]!, { value: 'one', label: 'One' }]}
      />
    </View>
  ),
  play: async () => {
    const bareCell = (group: string, label: string, padding: string) => {
      const cell = within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', {
        name: label,
      })
      expect(cell.textContent).toBe(label)
      expect(getComputedStyle(cell).padding).toBe(padding)
      const text = getComputedStyle(within(cell).getByText(label))
      expect(text.fontSize).toBe('14px')
      expect(text.fontWeight).toBe('400')
    }
    for (const label of ['One', 'Two', 'Three']) {
      bareCell('Bare', label, '6px 12px')
      bareCell('Dense', label, '4px 12px')
    }
    bareCell('Mixed', 'One', '6px 12px')
  },
}

/** Every render mode carries its disabled reason as a tooltip over the control. */
export const DisabledReasonEveryMode: Story = {
  render: () => (
    <View className="w-72 flex-col gap-6 p-4">
      {(['segment', 'radio', 'dropdown'] as const).map((mode) => (
        <Select
          key={mode}
          mode={mode}
          label={`${mode} field`}
          options={mode === 'radio' ? RADIO_OPTIONS : SHORT_OPTIONS}
          value={undefined}
          onValueChange={() => {}}
          disabled
          disabledReason={`${mode} is busy`}
        />
      ))}
    </View>
  ),
  play: async () => {
    const controls = [
      screen.getByRole('radiogroup', { name: 'segment field' }),
      screen.getByRole('radiogroup', { name: 'radio field' }),
      screen.getByRole('button', { name: 'dropdown field' }),
    ]
    for (const [i, mode] of ['segment', 'radio', 'dropdown'].entries()) {
      expect(controls[i]!.closest('[title]')).toHaveAttribute('title', `${mode} is busy`)
    }
  },
}

export const LabelNamesEveryRenderMode: Story = {
  render: () => (
    <View className="w-72 flex-col gap-6 p-4">
      <Stateful initial="two" mode="segment" options={SHORT_OPTIONS} label="Segment field" />
      <Stateful initial="collaborate" mode="radio" options={RADIO_OPTIONS} label="Radio field" />
      <Stateful initial="opt-1" mode="dropdown" options={LONG_OPTIONS} label="Dropdown field" />
      {/* A renderTrigger owns its own (richer) accessible content, so the
          dropdown must NOT overwrite it with the flat `label`. */}
      <Stateful
        initial="opt-2"
        mode="dropdown"
        options={LONG_OPTIONS}
        label="Custom trigger field"
        renderTrigger={({ selected }) => <Text>Currently: {selected?.label}</Text>}
      />
    </View>
  ),
  play: async () => {
    expect(await screen.findByRole('radiogroup', { name: 'Segment field' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Radio field' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dropdown field' })).toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Currently: Option 2' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Custom trigger field' })).not.toBeInTheDocument()
  },
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="flex-col gap-6">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only; not in RN's View type.
          dataSet={{ theme: t.id }}
          className="flex-col gap-3 rounded-md bg-bg-base p-4"
        >
          <Text variant="muted" size="sm">
            {t.name}
          </Text>
          <View className="flex-col gap-3">
            <Stateful initial="two" mode="segment" options={SHORT_OPTIONS} />
            <Stateful initial="collaborate" mode="radio" options={RADIO_OPTIONS} />
            {/* Dropdown trigger only — open content portals to
                document.body and escapes the per-row dataSet scope.
                The trigger itself IS scoped, so border + hover
                contrast across themes can be validated here. The
                open-popover content theming is verified via the
                Storybook toolbar theme switcher instead. */}
            <Stateful initial="opt-3" mode="dropdown" options={LONG_OPTIONS} />
          </View>
        </View>
      ))}
    </View>
  ),
}
