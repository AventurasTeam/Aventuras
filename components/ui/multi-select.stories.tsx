// ThemeMatrix is partial: the open overlay portals past the per-row dataSet scope; check it with
// the theme switcher (docs/ui/components.md → Storybook story conventions).
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test'

import { themes } from '@/lib/themes'

import { expectFocusRing, expectInsetFocusRing } from './focus-ring-probe'
import { MultiSelect, MultiSelectList } from './multi-select'
import { type MultiSelectOption } from './multi-select-state'
import { Text } from './text'

const meta: Meta<typeof MultiSelect> = {
  title: 'Primitives/MultiSelect',
  component: MultiSelect,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof MultiSelect>

const OPTIONS: MultiSelectOption[] = [
  { value: 'classifier' },
  { value: 'retrieval' },
  { value: 'provider' },
  { value: 'embedder' },
  { value: 'pipeline' },
  { value: 'lore_mgmt', label: 'lore mgmt' },
  { value: 'translation' },
  { value: 'chapter_close', label: 'chapter close' },
]

function Stateful({
  initial,
  options = OPTIONS,
  prefix = 'Subsystem',
  disabled,
  disabledReason,
}: {
  initial: string[]
  options?: MultiSelectOption[]
  prefix?: string
  disabled?: boolean
  disabledReason?: string
}) {
  const [selected, setSelected] = useState<string[]>(initial)
  return (
    <MultiSelect
      prefix={prefix}
      options={options}
      selected={selected}
      onChange={setSelected}
      disabled={disabled}
      disabledReason={disabledReason}
    />
  )
}

export const Basic: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={OPTIONS.map((o) => o.value)} />
    </View>
  ),
}

export const Partial: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={['classifier', 'retrieval', 'provider', 'embedder']} />
    </View>
  ),
}

export const None: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={[]} />
    </View>
  ),
}

/** No options: nothing is filtered out, and there is nothing to open. */
export const NoOptions: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={[]} options={[]} />
    </View>
  ),
  play: async () => {
    const trigger = screen.getByRole('button', { name: 'Subsystem: all' })
    expect(trigger).toBeDisabled()
    expect(getComputedStyle(trigger).opacity).toBe('0.5')
    // Not userEvent, which refuses a target the pointer can't reach.
    await fireEvent.click(trigger)
    // An opened one mounts in the same task; the wait gives a late one its chance.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** A disabled trigger says why on hover; an enabled one has nothing to explain. */
export const Disabled: Story = {
  render: () => (
    <View className="w-72 gap-4 p-4">
      <Stateful initial={['classifier']} disabled disabledReason="Capture is off" />
      <Stateful prefix="Live" initial={['classifier']} disabledReason="Capture is off" />
    </View>
  ),
  play: async () => {
    const reasonOver = (name: RegExp) =>
      screen.getByRole('button', { name }).closest('[title]')?.getAttribute('title')
    expect(reasonOver(/^Subsystem:/)).toBe('Capture is off')
    expect(reasonOver(/^Live:/)).toBeUndefined()
  },
}

// The trigger refuses to OPEN while disabled, so the only way to reach an open overlay
// under a live `disabled` is to flip the prop after opening — a save starting under an
// already-open filter. Driven through a harness because the setter must be called from
// outside the modal, which aria-hides every control around it.
let setStoryDisabled: ((next: boolean) => void) | null = null

function DisableAfterOpen() {
  const [disabled, setDisabled] = useState(false)
  useEffect(() => {
    setStoryDisabled = setDisabled
    return () => {
      setStoryDisabled = null
    }
  }, [])
  return <Stateful initial={['classifier']} disabled={disabled} />
}

export const DisabledWhileOpen: Story = {
  render: () => (
    <View className="w-72 p-4">
      <DisableAfterOpen />
    </View>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /^Subsystem:/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select all' })).toBeVisible())

    setStoryDisabled?.(true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled()
    // RN-Web renders the row as a div, which jest-dom never reports as disabled.
    const row = screen.getByRole('checkbox', { name: 'retrieval' })
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(row).toHaveAttribute('tabindex', '-1')
  },
}

export const PerOptionDisabled: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful
        initial={['classifier', 'retrieval']}
        options={[
          { value: 'classifier' },
          { value: 'retrieval' },
          { value: 'provider', disabled: true, label: 'provider (gated)' },
          { value: 'embedder' },
        ]}
      />
    </View>
  ),
}

export const NarrowContainer: Story = {
  render: () => (
    <View className="w-40 p-4">
      <Stateful initial={['classifier', 'retrieval']} prefix="Source" />
    </View>
  ),
}

export const ThemeMatrix: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Trigger-state matrix (closed). Open the overlay via the toolbar theme switcher to verify open-state tones.',
      },
    },
  },
  render: () => (
    <View className="flex-row flex-wrap gap-6 p-6">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only; not in RN's View type.
          dataSet={{ theme: t.id }}
          className="flex-col items-start gap-2 rounded-md border border-border bg-bg-base p-4"
        >
          <Text size="xs" variant="muted">
            {t.name}
          </Text>
          <Stateful initial={['classifier', 'retrieval']} />
        </View>
      ))}
    </View>
  ),
}

function StatefulList({ disabled }: { disabled?: boolean }) {
  const [selected, setSelected] = useState<string[]>(['classifier'])
  return (
    <>
      <Text>{`selected:${selected.length}`}</Text>
      <MultiSelectList
        options={OPTIONS}
        selected={selected}
        onChange={setSelected}
        disabled={disabled}
      />
    </>
  )
}

// One checkbox per option, carrying its own state, and Space toggles it as a checkbox does.
export const RowIsTheOneCheckbox: Story = {
  render: () => (
    <View className="w-72 p-4">
      <StatefulList />
    </View>
  ),
  play: async () => {
    expect(screen.getAllByRole('checkbox')).toHaveLength(OPTIONS.length)
    const row = screen.getByRole('checkbox', { name: 'retrieval' })
    expect(row).not.toBeChecked()
    row.focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(row).toBeChecked())
    expect(screen.getByText('selected:2')).toBeVisible()
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getAllByRole('checkbox')[2])
  },
}

/** The bulk actions and the rows draw the theme's ring; a row draws it inset, inside its scroller. */
export const KeyboardFocusShows: Story = {
  render: () => (
    <View className="w-72 p-4">
      <StatefulList />
    </View>
  ),
  play: async () => {
    await expectFocusRing(screen.getByRole('button', { name: 'Select all' }))
    await expectFocusRing(screen.getByRole('button', { name: 'Clear all' }))
    await expectInsetFocusRing(screen.getByRole('checkbox', { name: 'classifier' }))
  },
}

/** A held Space is one press: its repeats toggle nothing back, and scroll nothing. */
export const HeldSpaceTogglesOnce: Story = {
  render: () => (
    <View className="w-72 p-4">
      <StatefulList />
    </View>
  ),
  play: async () => {
    const row = screen.getByRole('checkbox', { name: 'retrieval' })
    // Dispatched by hand: user-event's held keys carry `repeat: false`.
    const ran: boolean[] = []
    for (const repeat of [false, true, true, true]) {
      const press = { key: ' ', repeat, bubbles: true, cancelable: true }
      ran.push(row.dispatchEvent(new KeyboardEvent('keydown', press)))
      // Between repeats the row takes its new state, as a held key leaves it time to.
      await waitFor(() => expect(row).toBeChecked())
    }
    expect(screen.getByText('selected:2')).toBeVisible()
    // `false` is a cancelled keydown.
    expect(ran).toEqual([false, false, false, false])
  },
}

/** The popover's surface and `bg-raised` are one colour in Default Light, so a row takes the tint. */
export const RowHoverShowsInDefaultLight: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={['classifier']} />
    </View>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /^Subsystem:/ }))
    const row = await screen.findByRole('checkbox', { name: 'retrieval' })
    await waitFor(() => expect(row).toBeVisible())
    expect(row).toHaveClass('active:bg-tint-press')

    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    const clear = 'rgba(0, 0, 0, 0)'
    const paintOf = (element: Element) => getComputedStyle(element).backgroundColor
    let surface = row.parentElement!
    while (paintOf(surface) === clear) surface = surface.parentElement!
    await browser.userEvent.hover(row)
    await waitFor(() => expect([clear, paintOf(surface)]).not.toContain(paintOf(row)))
  },
}

// The bulk actions sit outside the row list, so gating only onToggle left Select all and
// Clear all live while a save was in flight — enough to submit one scene and show the
// failure over another. Asserted as disabled rather than as clicks that change nothing:
// a control announced as enabled is still a trap for keyboard and screen-reader users
// even when its handler is inert, and user-event refuses to click a truly gated one.
export const ListDisabled: Story = {
  render: () => (
    <View className="w-72 p-4">
      <StatefulList disabled />
    </View>
  ),
  play: async () => {
    expect(screen.getByText('selected:1')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled()
    // The rows stay gated too, which was already true and must remain so. Asserted on
    // the ARIA attributes rather than toBeDisabled: RN-Web renders the row as a div,
    // which jest-dom never reports as disabled however it is marked up.
    const row = screen.getByRole('checkbox', { name: 'retrieval' })
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(row).toHaveAttribute('tabindex', '-1')
  },
}

const STATUS_OPTIONS: MultiSelectOption[] = [
  {
    value: '2xx',
    leading: <View testID="leading-2xx" className="size-2 rounded-full bg-success-mark" />,
  },
  {
    value: '4xx',
    leading: <View testID="leading-4xx" className="size-2 rounded-full bg-warning-mark" />,
  },
  {
    value: '5xx',
    // Named, as a mark drawn elsewhere can be: the row's name must not take it in.
    leading: (
      <View
        testID="leading-5xx"
        role="img"
        aria-label="Server error"
        className="size-2 rounded-full bg-danger-mark"
      />
    ),
  },
]

// The row's children run Checkbox, mark, label; the first two are hidden from assistive tech.
function expectMarkBeforeLabel(value: string) {
  const row = screen.getByRole('checkbox', { name: value })
  const mark = within(row).getByTestId(`leading-${value}`).parentElement!
  const label = within(row).getByText(value)
  expect(mark).toHaveAttribute('aria-hidden', 'true')
  expect(mark.previousElementSibling).toHaveAttribute('aria-hidden', 'true')
  expect(mark.nextElementSibling).toBe(label)
}

/** An option's leading mark sits before its label in the row; the label alone still names it. */
export const LeadingMark: Story = {
  render: () => (
    <View className="w-72 p-4">
      <Stateful initial={['2xx', '4xx', '5xx']} options={STATUS_OPTIONS} prefix="Status" />
    </View>
  ),
  play: async () => {
    // Only the rows draw it, never the trigger.
    expect(screen.queryByTestId('leading-4xx')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Status:/ }))
    await screen.findByRole('checkbox', { name: '4xx' })
    for (const value of ['2xx', '4xx', '5xx']) expectMarkBeforeLabel(value)
    expect(screen.getAllByTestId('leading-4xx')).toHaveLength(1)
  },
}

// The phone Sheet's rows are the in-sheet list's, which only native presents as a Sheet.
export const LeadingMarkInSheetList: Story = {
  render: () => (
    <View className="w-72 p-4">
      <MultiSelectList insideSheet options={STATUS_OPTIONS} selected={[]} onChange={() => {}} />
    </View>
  ),
  play: async () => {
    for (const value of ['2xx', '4xx', '5xx']) expectMarkBeforeLabel(value)
  },
}
