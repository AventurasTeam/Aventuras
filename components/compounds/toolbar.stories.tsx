import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Chip } from '@/components/ui/chip'
import { expectFocusRing } from '@/components/ui/focus-ring-probe'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { themes } from '@/lib/themes'

import { Toolbar } from './toolbar'

const SORT_OPTIONS = [
  { value: 'last-opened', label: 'Last opened' },
  { value: 'created', label: 'Created' },
  { value: 'title', label: 'Title' },
] as const

const STORY_LIST_SCOPE = ['title', 'description', 'definition.genre.label', 'tags']

const meta: Meta<typeof Toolbar> = {
  title: 'Compounds/Toolbar',
  component: Toolbar,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 1100, padding: 16 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof Toolbar>

function FullHarness() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'favorited' | 'archived'>('all')
  const [sort, setSort] = useState('last-opened')
  return (
    <Toolbar>
      <Toolbar.Search
        value={query}
        onChange={setQuery}
        placeholder="Search title, description…"
        scope={STORY_LIST_SCOPE}
      />
      <Toolbar.FilterChips>
        <Chip selected={filter === 'all'} onPress={() => setFilter('all')}>
          All
        </Chip>
        <Chip selected={filter === 'favorited'} onPress={() => setFilter('favorited')}>
          Favorited
        </Chip>
        <Chip selected={filter === 'archived'} onPress={() => setFilter('archived')}>
          Archived
        </Chip>
      </Toolbar.FilterChips>
      <Toolbar.Sort value={sort} onChange={setSort} label="Sort" options={[...SORT_OPTIONS]} />
    </Toolbar>
  )
}

export const FullStoryListShape: Story = {
  render: () => <FullHarness />,
}

export const SearchOnly: Story = {
  render: () => {
    const [query, setQuery] = useState('')
    return (
      <Toolbar>
        <Toolbar.Search value={query} onChange={setQuery} placeholder="Search…" scope={['name']} />
      </Toolbar>
    )
  },
}

export const SearchAndFilterChips: Story = {
  render: () => {
    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState<'all' | 'staged' | 'retired'>('all')
    return (
      <Toolbar>
        <Toolbar.Search
          value={query}
          onChange={setQuery}
          placeholder="Search characters…"
          scope={['name', 'description', 'tags']}
        />
        <Toolbar.FilterChips>
          <Chip selected={filter === 'all'} onPress={() => setFilter('all')}>
            All
          </Chip>
          <Chip selected={filter === 'staged'} onPress={() => setFilter('staged')}>
            Staged
          </Chip>
          <Chip selected={filter === 'retired'} onPress={() => setFilter('retired')}>
            Retired
          </Chip>
        </Toolbar.FilterChips>
      </Toolbar>
    )
  },
}

export const NarrowContainerStacks: Story = {
  decorators: [
    (Story) => (
      <View style={{ width: 600, padding: 16 }}>
        <Story />
      </View>
    ),
  ],
  render: () => <FullHarness />,
}

export const PhoneContainer: Story = {
  decorators: [
    (Story) => (
      <View style={{ width: 360, padding: 12 }}>
        <Story />
      </View>
    ),
  ],
  render: () => <FullHarness />,
}

export const DisabledSearch: Story = {
  render: () => (
    <Toolbar>
      <Toolbar.Search
        value=""
        onChange={fn()}
        placeholder="Search…"
        scope={['name']}
        disabled
        disabledReason="Generation is in flight. Cancel to edit."
      />
      <Toolbar.FilterChips>
        <Chip selected onPress={fn()}>
          All
        </Chip>
      </Toolbar.FilterChips>
      <Toolbar.Sort value="title" onChange={fn()} label="Sort" options={[...SORT_OPTIONS]} />
    </Toolbar>
  ),
}

export const SortForcesDropdownAtThreeOptions: Story = {
  render: () => {
    const [sort, setSort] = useState('title')
    return (
      <Toolbar>
        <Toolbar.Search value="" onChange={fn()} placeholder="Search…" scope={['title']} />
        <Toolbar.Sort value={sort} onChange={setSort} label="Sort" options={[...SORT_OPTIONS]} />
      </Toolbar>
    )
  },
  play: async () => {
    // Even at 3 options (which would normally route to segment in
    // Select's cardinality cascade), Sort renders as a dropdown
    // trigger. The trigger has the chevron + selected value.
    const trigger = screen.getByRole('button', { name: /Sort: Title/ })
    expect(trigger).toBeInTheDocument()
  },
}

const WIDE_SORT_OPTIONS = [...SORT_OPTIONS, { value: 'skipped', label: 'Skipped for budget' }]

/** The trigger is as wide as its longest option, whichever is picked. */
export const SortKeepsItsWidth: Story = {
  render: () => {
    const [sort, setSort] = useState('title')
    return (
      <View className="flex-row">
        <Toolbar.Sort value={sort} onChange={setSort} label="Sort" options={WIDE_SORT_OPTIONS} />
      </View>
    )
  },
  play: async () => {
    const trigger = screen.getByRole('button', { name: /^Sort: / })
    const widthOf = (of: Element | Range) => of.getBoundingClientRect().width
    const width = widthOf(trigger)
    const spare: number[] = []
    for (const { label } of WIDE_SORT_OPTIONS) {
      await userEvent.click(trigger)
      await userEvent.click(await screen.findByRole('option', { name: label }))
      // The options that hold the width are not spoken.
      await waitFor(() => expect(trigger).toHaveAccessibleName(`Sort: ${label}`))
      expect(widthOf(trigger)).toBe(width)
      const value = within(trigger).getAllByText(label).at(-1)!
      const drawn = document.createRange()
      drawn.selectNodeContents(value)
      spare.push(widthOf(value) - widthOf(drawn))
    }
    // The longest one fills its room, and none is cut.
    expect(Math.min(...spare)).toBeCloseTo(0, 0)
  },
}

export const ScopeHelpOpensPopover: Story = {
  render: () => <FullHarness />,
  play: async () => {
    const help = screen.getByRole('button', { name: t('toolbar.searchScope') })
    await userEvent.click(help)
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: t('toolbar.searchScope') })).toBeInTheDocument()
    })
    expect(
      screen.getByText(t('toolbar.searchScopeFields', { fields: STORY_LIST_SCOPE.join(' · ') })),
    ).toBeInTheDocument()
  },
}

export const ScopeHelpShowsItsFocus: Story = {
  render: () => <FullHarness />,
  play: async () => {
    screen.getByPlaceholderText('Search title, description…').focus()
    await expectFocusRing(screen.getByRole('button', { name: t('toolbar.searchScope') }))
  },
}

export const SearchTextChanges: Story = {
  render: () => <FullHarness />,
  play: async () => {
    const input = screen.getByPlaceholderText('Search title, description…')
    await userEvent.click(input)
    await userEvent.type(input, 'aria')
    await waitFor(() => expect(input).toHaveValue('aria'))
  },
}

export const ThemeMatrix: Story = {
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <View style={{ width: '100%' }}>
        <Story />
      </View>
    ),
  ],
  render: () => (
    <View className="flex-col gap-3">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="overflow-hidden rounded-md border border-border bg-bg-base p-3"
        >
          <View className="pb-2">
            <Text variant="muted" size="xs">
              {t.name}
            </Text>
          </View>
          <Toolbar>
            <Toolbar.Search
              value=""
              onChange={fn()}
              placeholder="Search title, description…"
              scope={STORY_LIST_SCOPE}
            />
            <Toolbar.FilterChips>
              <Chip selected onPress={fn()}>
                All
              </Chip>
              <Chip onPress={fn()}>Favorited</Chip>
              <Chip onPress={fn()}>Archived</Chip>
            </Toolbar.FilterChips>
            <Toolbar.Sort
              value="last-opened"
              onChange={fn()}
              label="Sort"
              options={[...SORT_OPTIONS]}
            />
          </Toolbar>
        </View>
      ))}
    </View>
  ),
}

const REST_MS = 150
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A screen covering the toolbar lays it out 0 px wide, which says nothing about its width. */
export const HiddenAndShownKeepsItsLayout: Story = {
  render: () => (
    <View testID="frame">
      <FullHarness />
    </View>
  ),
  play: async () => {
    const input = screen.getByPlaceholderText('Search title, description…')
    const oneLine = () => {
      const field = input.getBoundingClientRect()
      const chip = screen.getByText('Archived').getBoundingClientRect()
      expect(chip.left).toBeGreaterThan(field.right)
      expect(chip.top).toBeLessThan(field.bottom)
    }
    await waitFor(oneLine)
    const frame = screen.getByTestId('frame')

    frame.style.display = 'none'
    await pause(REST_MS)
    // A change of layout remounts the search.
    await expect(input.isConnected).toBe(true)

    frame.style.display = ''
    await pause(REST_MS)
    await expect(input.isConnected).toBe(true)
    oneLine()
  },
}
