import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'

import { SectionStrip, type SectionMarks } from './section-strip'
import type { ProbeSectionId } from './view-types'
import { parkPointer } from '../../stories/row-frame'

// CI runs plays several times slower than local.
const WAIT = { timeout: 5000 }
const LABEL = 'Capture section'
const NAMES = [
  'Selected',
  'Queries',
  'Entities',
  'Lore',
  'Happenings',
  'Threads',
  'Chapter summaries',
]
const MARKS: SectionMarks = {
  lore: { kind: 'approximate', label: 'approximate' },
  chapters: { kind: 'refused', label: "can't simulate" },
}

// A plain spy never passes the value back, so every story without `PassingStrip` is a frozen host.
const onValueChange = fn<(id: ProbeSectionId) => void>()

const meta: Meta<typeof SectionStrip> = {
  title: 'Compounds/Diagnostics/Probe/SectionStrip',
  component: SectionStrip,
  parameters: { layout: 'padded' },
  args: { value: 'selected', onValueChange, panelId: 'panel' },
  decorators: [
    (Story) => (
      <View>
        <TierMark />
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof SectionStrip>

function PassingStrip(props: ComponentProps<typeof SectionStrip>) {
  const [value, setValue] = useState(props.value)
  return (
    <SectionStrip
      {...props}
      value={value}
      onValueChange={(id) => {
        props.onValueChange(id)
        setValue(id)
      }}
    />
  )
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name })

const inkOf = (element: Element) => getComputedStyle(element).color

/** A theme variable in the form computed styles report it. */
function themeInk(variable: string, host: Element): string {
  const swatch = document.createElement('span')
  swatch.style.color = `var(${variable})`
  host.append(swatch)
  const ink = inkOf(swatch)
  swatch.remove()
  return ink
}

/** Seven tabs, `Selected` first, in a list told apart from the hub's own by its name. */
export const DesktopStrip: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const strip = await screen.findByRole('tablist', { name: LABEL }, WAIT)
    const tabs = within(strip).getAllByRole('tab')
    expect(tabs.map((el) => el.textContent)).toEqual(NAMES)
    expect(tab('Selected')).toHaveAttribute('aria-selected', 'true')
    // Each trigger controls the caller's panel and has the id that names it.
    for (const el of tabs) expect(el).toHaveAttribute('aria-controls', 'panel')
    expect(tab('Selected').id).toBe('panel-selected')
    expect(tab('Chapter summaries').id).toBe('panel-chapters')
    expect(screen.queryByRole('button', { name: LABEL })).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  },
}

/** A mark draws its glyph in its tone, under a pointer too, and speaks its words in the tab's name. */
export const MarksOnTheStrip: Story = {
  args: { marks: MARKS },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByRole('tablist', { name: LABEL }, WAIT)
    const drawn = [
      ['Lore', 'approximate', '≈', '--warning-text'],
      ['Chapter summaries', "can't simulate", '✕', '--danger-text'],
    ] as const
    // Only Vitest can move the browser's own pointer.
    const browser = await import('vitest/browser').catch(() => null)
    for (const [name, words, glyph, tone] of drawn) {
      const trigger = tab(new RegExp(`^${name}\\s+${words}$`))
      const mark = within(trigger).getByRole('img', { name: words })
      expect(mark).toBeVisible()
      const drawnGlyph = within(mark).getByText(glyph)
      expect(drawnGlyph).toHaveAttribute('aria-hidden', 'true')
      expect(inkOf(drawnGlyph)).toBe(themeInk(tone, trigger))
      if (browser === null) continue
      await browser.userEvent.hover(trigger)
      // The label taking the hover colour shows the pointer arrived.
      const primary = themeInk('--fg-primary', trigger)
      await waitFor(() => expect(inkOf(within(trigger).getByText(name))).toBe(primary), WAIT)
      expect(inkOf(drawnGlyph)).toBe(themeInk(tone, trigger))
    }
    await parkPointer()
    expect(screen.getAllByRole('img')).toHaveLength(2)
  },
}

/** A press asks; the strip shows nothing new until the host passes the value back. */
export const PressIsControlled: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByRole('tablist', { name: LABEL }, WAIT)
    await userEvent.click(tab('Lore'))
    expect(onValueChange).toHaveBeenCalledWith('lore')
    // A frozen host hears the press and then the focus it moves: both name the same section.
    expect(onValueChange.mock.calls.every(([id]) => id === 'lore')).toBe(true)
    expect(tab('Selected')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Lore')).toHaveAttribute('aria-selected', 'false')
  },
}

/** Arrow keys move between the triggers and select as they go, round from the last to the first. */
export const ArrowKeysMoveAndSelect: Story = {
  render: (args) => <PassingStrip {...args} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByRole('tablist', { name: LABEL }, WAIT)
    tab('Selected').focus()
    for (const [key, name] of [
      ['{ArrowRight}', 'Queries'],
      ['{End}', 'Chapter summaries'],
      ['{ArrowRight}', 'Selected'],
      ['{ArrowLeft}', 'Chapter summaries'],
    ] as const) {
      await userEvent.keyboard(key)
      await waitFor(() => expect(tab(name)).toHaveFocus(), WAIT)
      expect(tab(name)).toHaveAttribute('aria-selected', 'true')
    }
    expect(onValueChange.mock.calls.map(([id]) => id)).toEqual([
      'queries',
      'chapters',
      'selected',
      'chapters',
    ])
  },
}

const selectPlay = (tier: Tier, height: number) => async () => {
  await waitForTier(tier, WAIT)
  const trigger = await screen.findByRole('button', { name: LABEL }, WAIT)
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(trigger).toHaveTextContent(/^Selected$/)
  await waitFor(() => expect(trigger.getBoundingClientRect().height).toBe(height), WAIT)

  await userEvent.click(trigger)
  const list = await screen.findByRole('listbox', undefined, WAIT)
  const options = within(list).getAllByRole('option')
  expect(options.map((el) => el.textContent)).toEqual([
    'Selected',
    'Queries',
    'Entities',
    'Lore · approximate',
    'Happenings',
    'Threads',
    "Chapter summaries · can't simulate",
  ])

  await userEvent.click(within(list).getByRole('option', { name: 'Lore · approximate' }))
  await waitFor(() => expect(onValueChange).toHaveBeenCalledWith('lore'), WAIT)
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), WAIT)
  expect(trigger).toHaveTextContent(/^Selected$/)
}

/** Tablet: seven tabs overflow the strip, so they are a Select, its marks in words. */
export const TabletSelect: Story = {
  globals: { viewport: { value: 'tablet' } },
  args: { marks: MARKS },
  play: selectPlay('tablet', 40),
}

/** Phone: the same Select, at the 44 px touch floor. */
export const PhoneSelect: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { marks: MARKS },
  play: selectPlay('phone', 44),
}

/** Compact density shrinks the control's own height; the floor holds. */
export const PhoneSelectCompact: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'compact' },
  args: { marks: MARKS },
  play: selectPlay('phone', 44),
}
