import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor } from 'storybook/test'

import { themes } from '@/lib/themes'

import { Autocomplete } from './autocomplete'
import { Text } from './text'

const ERA_NAMES = ['Reiwa', 'Heisei', 'Showa', 'Taisho', 'Meiji'] as const

const meta: Meta<typeof Autocomplete> = {
  title: 'Primitives/Autocomplete',
  component: Autocomplete,
  parameters: {
    layout: 'centered',
    // Autocomplete renders a popover-shaped surface anchored beneath
    // the input. Story canvas needs vertical room for the dropdown to
    // be visible without clipping.
  },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View className="w-80" style={{ minHeight: 400 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof Autocomplete>

function ControlledAutocomplete(
  props: Omit<ComponentProps<typeof Autocomplete>, 'value' | 'onValueChange'> & {
    initialValue?: string
  },
) {
  const { initialValue = '', ...rest } = props
  const [value, setValue] = useState(initialValue)
  return <Autocomplete value={value} onValueChange={setValue} {...rest} />
}

export const Default: Story = {
  render: (args) => (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" {...args} />
  ),
}

/**
 * No source list — degrades to free-form input. The `+ Add new` row
 * appears as soon as anything is typed.
 */
export const EmptySource: Story = {
  render: () => <ControlledAutocomplete placeholder="Type anything…" />,
}

/** A part ending in a capital sigma lowercases to the final form, unlike the same letter inside a name. */
export const FindsAPartEndingInACapitalSigma: Story = {
  render: () => (
    <ControlledAutocomplete sourceList={['ΟΔΟΣΕΙΟ', 'Reiwa']} placeholder="Category…" />
  ),
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Category…')
    await userEvent.click(input)
    await userEvent.type(input, 'ΟΔΟΣ')
    await expect(await screen.findByRole('option', { name: 'ΟΔΟΣΕΙΟ' })).toBeVisible()
    await expect(screen.queryByRole('option', { name: 'Reiwa' })).toBeNull()
  },
}

/**
 * `casingNormalization: 'canonical'` (default) — typing "reiwa"
 * commits as "Reiwa" against the canonical source list, with no tail row.
 */
export const CanonicalCasing: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <View className="gap-3">
      <Text size="sm" variant="muted">
        Type &quot;reiwa&quot; (lowercase) and press Enter — commits as &quot;Reiwa&quot;.
      </Text>
      <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" onCommit={onCommit} />
    </View>
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 'reiwa')
    await screen.findByRole('option', { name: 'Reiwa' })
    expect(screen.queryByRole('option', { name: '+ Add new: "reiwa"' })).toBeNull()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Reiwa'))
  },
}

/**
 * `casingNormalization: 'as-typed'` — a case-only variant gets its own tail
 * row, so re-casing is a deliberate pick; Enter still picks the entry.
 */
export const AsTypedCasing: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <View className="gap-3">
      <Text size="sm" variant="muted">
        Type &quot;reiwa&quot; (lowercase): Enter keeps &quot;Reiwa&quot;, the + Add new row commits
        &quot;reiwa&quot;.
      </Text>
      <ControlledAutocomplete
        sourceList={ERA_NAMES}
        casingNormalization="as-typed"
        placeholder="Tag…"
        onCommit={onCommit}
      />
    </View>
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Tag…')
    await userEvent.click(input)
    await userEvent.type(input, 'reiwa')
    await userEvent.click(await screen.findByRole('option', { name: '+ Add new: "reiwa"' }))
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('reiwa'))
  },
}

/** as-typed's tail row ranks after the existing entry, so Enter keeps the entry's casing. */
export const AsTypedEnterKeepsTheEntry: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete
      sourceList={ERA_NAMES}
      casingNormalization="as-typed"
      placeholder="Tag…"
      onCommit={onCommit}
    />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Tag…')
    await userEvent.click(input)
    await userEvent.type(input, 'reiwa')
    await screen.findByRole('option', { name: '+ Add new: "reiwa"' })
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Reiwa'))
  },
}

/**
 * Tail-create row appears only when typed value doesn't exactly match
 * any source entry. Type something not in the list to see it.
 */
export const TailCreate: Story = {
  render: () => (
    <View className="gap-3">
      <Text size="sm" variant="muted">
        Type &quot;Genroku&quot; (not in source) — `+ Add new: &quot;Genroku&quot;` appears.
      </Text>
      <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" />
    </View>
  ),
}

export const Disabled: Story = {
  render: () => (
    <ControlledAutocomplete
      sourceList={ERA_NAMES}
      placeholder="Era name…"
      initialValue="Reiwa"
      disabled
    />
  ),
}

export const DisabledWithReason: Story = {
  render: () => (
    <ControlledAutocomplete
      sourceList={ERA_NAMES}
      placeholder="Era name…"
      initialValue="Reiwa"
      disabled
      disabledReason="Generation in progress — fields lock until complete"
    />
  ),
}

const RUN_REASON = 'Generation in progress — fields lock until complete'
const START_RUN = 'story:start-run'

// A run starts elsewhere, so the field keeps focus; the play function fires it.
function DisablingAutocomplete({ onCommit }: { onCommit?: (value: string) => void }) {
  const [disabled, setDisabled] = useState(false)
  useEffect(() => {
    const start = () => setDisabled(true)
    window.addEventListener(START_RUN, start)
    return () => window.removeEventListener(START_RUN, start)
  }, [])
  return (
    <ControlledAutocomplete
      sourceList={ERA_NAMES}
      placeholder="Era name…"
      disabled={disabled}
      disabledReason={RUN_REASON}
      onCommit={onCommit}
    />
  )
}

// A run disables every field at once; the reason's tooltip must not remount the input under it,
// and the focused input it keeps must not pick the row highlighted before the run.
export const KeepsItsInputAsARunStarts: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => <DisablingAutocomplete onCommit={onCommit} />,
  play: async ({ canvas, args }) => {
    const before = await canvas.findByPlaceholderText('Era name…')
    expect(before.closest('[title]')).toBeNull()
    await userEvent.click(before)
    await userEvent.type(before, 'reiw')
    await screen.findByRole('option', { name: 'Reiwa' })
    window.dispatchEvent(new Event(START_RUN))
    await waitFor(() =>
      expect(canvas.getByPlaceholderText('Era name…').closest('[title]')).toHaveAttribute(
        'title',
        RUN_REASON,
      ),
    )
    expect(canvas.getByPlaceholderText('Era name…')).toBe(before)
    expect(before).toHaveAttribute('readonly')
    expect(before).toHaveFocus()
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull())
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{ArrowDown}')
    expect(args.onCommit).not.toHaveBeenCalled()
    expect(screen.queryByRole('option')).toBeNull()
  },
}

export const FocusOpensDropdown: Story = {
  render: () => <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" />,
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    // All five era names appear as suggestions when input is empty
    for (const era of ERA_NAMES) {
      expect(screen.getByRole('option', { name: era })).toBeInTheDocument()
    }
  },
}

export const TypingFiltersSuggestions: Story = {
  render: () => <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" />,
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 'sho')
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Showa' })).toBeInTheDocument()
    })
    // 'Reiwa' is filtered out
    expect(screen.queryByRole('option', { name: 'Reiwa' })).not.toBeInTheDocument()
  },
}

export const TailCreateAppearsForUnknownTyped: Story = {
  render: () => <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" />,
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 'Genroku')
    await waitFor(() => {
      expect(screen.getByRole('option', { name: '+ Add new: "Genroku"' })).toBeInTheDocument()
    })
  },
}

export const SuggestionPickCommitsCanonical: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" onCommit={onCommit} />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 'reiw')
    const suggestion = await screen.findByRole('option', { name: 'Reiwa' })
    await userEvent.click(suggestion)
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Reiwa'))
  },
}

/** Enter on a whole entry commits it, not an earlier entry that contains it. */
export const EnterOnWholeEntryCommitsIt: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete
      sourceList={['Folklore', 'Lore']}
      placeholder="Category…"
      onCommit={onCommit}
    />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Category…')
    await userEvent.click(input)
    await userEvent.type(input, 'Lore')
    await screen.findByRole('option', { name: 'Lore' })
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Lore'))
  },
}

/** An accent typed as a letter and its mark is the entry's own: Enter takes it, with none to create. */
export const EnterTakesADecomposedWholeEntry: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete
      sourceList={['Ancient Caf\u00e9', 'Caf\u00e9']}
      placeholder="Category…"
      onCommit={onCommit}
    />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Category…')
    await userEvent.click(input)
    await userEvent.type(input, 'cafe\u0301')
    await waitFor(() =>
      expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
        'Caf\u00e9',
        'Ancient Caf\u00e9',
      ]),
    )
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Caf\u00e9'))
  },
}

/** as-typed too: only a re-casing is another entry, and it commits with the accent composed. */
export const AsTypedTakesADecomposedEntryAsItsOwn: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete
      sourceList={['Ancient Caf\u00e9', 'CAF\u00c9', 'Caf\u00e9']}
      casingNormalization="as-typed"
      placeholder="Category…"
      onCommit={onCommit}
    />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Category…')
    await userEvent.click(input)
    await userEvent.type(input, 'Cafe\u0301')
    await waitFor(() =>
      expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
        'Caf\u00e9',
        'CAF\u00c9',
        'Ancient Caf\u00e9',
      ]),
    )
    await userEvent.clear(input)
    await userEvent.type(input, 'cafe\u0301')
    await userEvent.click(await screen.findByRole('option', { name: /Add new/ }))
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('caf\u00e9'))
  },
}

/** A list holding two casings of one entry commits the one picked. */
export const PickingACaseVariantCommitsThePick: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete
      sourceList={['cosmology', 'Cosmology']}
      placeholder="Category…"
      onCommit={onCommit}
    />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Category…')
    await userEvent.click(input)
    await userEvent.type(input, 'cosmo')
    await userEvent.click(await screen.findByRole('option', { name: 'Cosmology' }))
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Cosmology'))
  },
}

export const TailCreateCommitsTyped: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" onCommit={onCommit} />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 'Genroku')
    const tail = await screen.findByRole('option', { name: '+ Add new: "Genroku"' })
    await userEvent.click(tail)
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Genroku'))
  },
}

/**
 * Keyboard navigation (desktop / tablet only): ArrowDown / ArrowUp
 * cycle through suggestions + tail-create row, Enter commits the
 * highlighted item, Escape closes the dropdown without committing.
 */
export const KeyboardNavigation: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" onCommit={onCommit} />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await userEvent.type(input, 's')
    // 'sho' typed — Showa highlighted on first ArrowDown
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalled())
    // Committed value should be one of the matches for "s" — Showa,
    // Heisei, or Taisho. Assert it's a canonical era name.
    const calls = (args.onCommit as ReturnType<typeof fn>).mock.calls
    expect(calls[0]![0]).toMatch(/^(Showa|Heisei|Taisho)$/)
  },
}

/**
 * Enter on a keyboard-navigated highlight commits even when the
 * typed value is empty. Spec's "empty Enter is no-op" rule covers
 * the bare-press case, not arrowed-to selections.
 */
export const KeyboardCommitWithEmptyTyped: Story = {
  args: { onCommit: fn() },
  render: ({ onCommit }) => (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" onCommit={onCommit} />
  ),
  play: async ({ canvas, args }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    // No typing — just navigate to the first suggestion and commit.
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith('Reiwa'))
  },
}

/**
 * ThemeMatrix renders the desktop/tablet inline path because the
 * suggestions render within the parent's `dataSet={{theme}}` scope
 * (no portal). On phone tier the Sheet portals out and the per-row
 * theme attribute doesn't reach the suggestion list — that path is
 * verified via the global Storybook theme switcher.
 */
export const ThemeMatrix: Story = {
  render: () => (
    <View className="flex-col gap-6">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only; not in RN's View type.
          dataSet={{ theme: t.id }}
          className="flex-col gap-2 rounded-md bg-bg-base p-4"
          style={{ minHeight: 320 }}
        >
          <Text variant="muted" size="sm">
            {t.name}
          </Text>
          <View className="w-72">
            <ControlledAutocomplete
              initialValue="rei"
              sourceList={ERA_NAMES}
              placeholder="Era name…"
            />
          </View>
        </View>
      ))}
    </View>
  ),
}

/**
 * Virtualization smoke test — 1000-row source list renders only
 * the visible window. With `min-h-control-md` ≈ 40 px and a
 * `max-h-72` (288 px) popover, ~7–8 rows are visible at any time;
 * the rest stay unmounted until scrolled into view. Filter still
 * narrows correctly mid-list. If virtualization regresses to a
 * full mount, this story will visibly bog down on render.
 */
export const VirtualizedManyRows: Story = {
  render: () => {
    const MANY = useMemo(
      () => Array.from({ length: 1000 }, (_, i) => `Entry ${String(i + 1).padStart(4, '0')}`),
      [],
    )
    return <ControlledAutocomplete sourceList={MANY} placeholder="1000 entries…" />
  },
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('1000 entries…')
    await userEvent.click(input)
    // First entry should be in the rendered window on focus.
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Entry 0001' })).toBeInTheDocument()
    })
    // Far-off entry must NOT be in the DOM yet — the whole point
    // of virtualization is that it isn't mounted.
    expect(screen.queryByRole('option', { name: 'Entry 0500' })).not.toBeInTheDocument()
    // Type a unique substring that matches one row deep in the
    // list — filter result is small, that row should now render.
    await userEvent.type(input, '0500')
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Entry 0500' })).toBeInTheDocument()
    })
  },
}

const MANY_ENTRIES = Array.from({ length: 60 }, (_, i) => `Entry ${String(i + 1).padStart(2, '0')}`)

/** The open list's box and its field's, with the field `room` px above the window's lower edge. */
function fieldAboveTheEdge(
  room: number,
  play: (box: () => { list: DOMRect; field: DOMRect }, input: HTMLElement) => Promise<void>,
): Story {
  return {
    parameters: { layout: 'fullscreen' },
    render: () => (
      <View className="min-h-screen justify-end" style={{ paddingBottom: room }}>
        <ControlledAutocomplete sourceList={MANY_ENTRIES} placeholder="Entry…" />
      </View>
    ),
    play: async ({ canvas }) => {
      const input = await canvas.findByPlaceholderText('Entry…')
      await userEvent.click(input)
      await screen.findByRole('option', { name: 'Entry 01' })
      const box = () => ({
        list: screen.getByRole('listbox').parentElement!.getBoundingClientRect(),
        field: input.parentElement!.getBoundingClientRect(),
      })
      await play(box, input)
    },
  }
}

/** With almost no room under the field the list stands over it, also once typing cuts it to a row. */
export const LowOnTheScreenOpensUpwards = fieldAboveTheEdge(40, async (box, input) => {
  await waitFor(() => {
    const { list, field } = box()
    expect(field.top - list.bottom).toBeCloseTo(4, 0)
    expect(list.height).toBeCloseTo(320, 0)
  })
  await userEvent.type(input, '42')
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
  await waitFor(() => {
    const { list, field } = box()
    expect(field.top - list.bottom).toBeCloseTo(4, 0)
    expect(list.height).toBeLessThan(320)
  })
})

/** With room for some of it the list stays under the field, and scrolls short of the edge. */
export const StopsShortOfTheWindowEdge = fieldAboveTheEdge(240, async (box) => {
  await waitFor(() => {
    const { list, field } = box()
    expect(list.top - field.bottom).toBeCloseTo(4, 0)
    expect(list.left).toBeCloseTo(field.left, 0)
    expect(window.innerHeight - list.bottom).toBeCloseTo(8, 0)
  })
})

// F2 flips `disabled` from a capture listener, so the open list isn't dismissed by a click.
function DisableToggleAutocomplete() {
  const [disabled, setDisabled] = useState(false)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') setDisabled((prev) => !prev)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])
  return (
    <ControlledAutocomplete sourceList={ERA_NAMES} placeholder="Era name…" disabled={disabled} />
  )
}

/** Disabling mid-pick closes an already-open list; re-enabling lets it open again. */
export const ClosesWhenDisabled: Story = {
  render: () => <DisableToggleAutocomplete />,
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    await userEvent.click(input)
    await screen.findByRole('option', { name: 'Reiwa' })

    await userEvent.keyboard('{F2}')
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: 'Reiwa' })).not.toBeInTheDocument(),
    )

    await userEvent.keyboard('{F2}')
    await userEvent.click(document.body)
    await userEvent.click(input)
    expect(await screen.findByRole('option', { name: 'Reiwa' })).toBeInTheDocument()
  },
}

export const DisabledNoDropdown: Story = {
  render: () => (
    <ControlledAutocomplete
      sourceList={ERA_NAMES}
      placeholder="Era name…"
      initialValue="Reiwa"
      disabled
    />
  ),
  play: async ({ canvas }) => {
    const input = await canvas.findByPlaceholderText('Era name…')
    fireEvent.focus(input)
    // No suggestion buttons should appear in disabled state
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByRole('option', { name: 'Reiwa' })).not.toBeInTheDocument()
  },
}
