import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'

import { GroupRow, RowStandIn } from './group-row'
import { box } from '../../stories/row-frame'
import { PHONE, WAIT } from '../../stories/tab-plays'

const OPENS = 'Active and in-scene entities (2), 1,320 tokens'
const TAGGED = 'Brass key, held, 1,020 tokens'

/** One of each form: a group that opens, a plain row, and a plain row with a tag. */
function ThreeForms() {
  const [open, setOpen] = useState(false)
  return (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow
        label="Active and in-scene entities (2)"
        tokens={1320}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        <GroupRow nested label="Aria" tokens={1200} />
        <GroupRow nested label="Kael" tokens={120} />
      </GroupRow>
      <GroupRow label="Recent buffer" tokens={1820} />
      <GroupRow label="Brass key" tokens={20} tag="held" />
    </View>
  )
}

const meta: Meta<typeof ThreeForms> = {
  title: 'Compounds/Diagnostics/Probe/GroupRow',
  component: ThreeForms,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof ThreeForms>

const group = () => screen.getByRole('button', { name: OPENS })
/** The row a label is on. */
function rowOf(label: string): HTMLElement {
  const row = screen.getByText(label).closest<HTMLElement>('[data-testid="probe-group-row"]')
  if (row === null) throw new Error(`No row labelled ${label}`)
  return row
}
const textsOf = (row: HTMLElement) =>
  Array.from(row.children, (part) => part.textContent ?? '').filter((text) => text !== '')
const glyphOf = (row: HTMLElement) => row.querySelector('svg')?.innerHTML
const expectOpen = (open: boolean) =>
  waitFor(() => expect(group()).toHaveAttribute('aria-expanded', String(open)), WAIT)

/** The group alone is a button; its rows are there only while it is open, set in under it. */
export const Forms: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getAllByRole('button')).toEqual([group()])
    await expectOpen(false)
    await expect(screen.queryByText('Aria')).toBeNull()
    const closedGlyph = glyphOf(group())
    await expect(closedGlyph).toBeDefined()

    await userEvent.click(group())
    await expectOpen(true)
    await expect(glyphOf(group())).not.toBe(closedGlyph)
    const label = screen.getByText('Active and in-scene entities (2)')
    await expect(box(screen.getByText('Aria')).left).toBeGreaterThan(box(label).left)
    await expect(textsOf(rowOf('Aria'))).toEqual(['Aria', '1,200'])
    await expect(textsOf(rowOf('Kael'))).toEqual(['Kael', '120'])

    await userEvent.click(group())
    await expectOpen(false)
    await expect(screen.queryByText('Aria')).toBeNull()

    const plain = rowOf('Recent buffer')
    await expect(textsOf(plain)).toEqual(['Recent buffer', '1,820'])
    await expect(plain.getAttribute('role')).toBeNull()
    await expect(plain.querySelector('svg')).toBeNull()
    // No chevron, and still in the label column.
    await expect(box(screen.getByText('Recent buffer')).left).toBeCloseTo(box(label).left, 0)
    await expect(textsOf(rowOf('Brass key'))).toEqual(['Brass key', 'held', '20'])
  },
}

/** A button is named by its own words alone, so they say the tag too. */
export const TaggedGroupSaysItsTag: Story = {
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label="Brass key" tag="held" tokens={1020} onToggle={() => {}} />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByRole('button', { name: TAGGED })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  },
}

export const OneTokenIsSingular: Story = {
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label="Active threads (1)" tokens={1} onToggle={() => {}} />
      <GroupRow label="Brass key" tag="held" tokens={1} onToggle={() => {}} />
      <GroupRow label="Their factions (1)" tokens={2} onToggle={() => {}} />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const names = screen.getAllByRole('button').map((row) => row.getAttribute('aria-label'))
    await expect(names).toEqual([
      'Active threads (1), 1 token',
      'Brass key, held, 1 token',
      'Their factions (1), 2 tokens',
    ])
  },
}

const RULE = 'rgb(228, 228, 231)'

type Rule = { colour: string; from: number; to: number }

/** The hairline under a row: the first border drawn at or above `inside`, end to end. */
function ruleUnder(inside: HTMLElement): Rule | null {
  for (let at: HTMLElement | null = inside; at !== null; at = at.parentElement) {
    const { borderBottomWidth, borderBottomColor } = getComputedStyle(at)
    if (borderBottomWidth !== '1px') continue
    return { colour: borderBottomColor, from: box(at).left, to: box(at).right }
  }
  return null
}

/** One line from edge to edge under every row, a group's own rows and their second lines included. */
export const ARuleUnderEachRow: Story = {
  globals: { theme: 'default-light' },
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label="Their factions (1)" tokens={90} open onToggle={() => {}}>
        <GroupRow nested label="The river guild" tokens={90} />
      </GroupRow>
      <GroupRow label="Recent buffer" tokens={1820} />
      <GroupRow label="Ysolde" tag="entity" tokens={40} detail="matched tide" />
      <RowStandIn>Nothing seated</RowStandIn>
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const whole = { colour: RULE, from: 0, to: document.documentElement.clientWidth }
    const drawn = ['Their factions (1)', 'The river guild', 'Recent buffer', 'matched tide']
    for (const text of [...drawn, 'Nothing seated']) {
      await waitFor(
        () => expect([text, ruleUnder(screen.getByText(text))]).toEqual([text, whole]),
        WAIT,
      )
    }
    // The match's line and its terms are one row: nothing is drawn between them.
    await expect(getComputedStyle(rowOf('Ysolde')).borderBottomWidth).toBe('0px')
    await expect(box(screen.getByText('matched tide')).top).toBeGreaterThanOrEqual(
      box(rowOf('Ysolde')).bottom,
    )
    // As clear of the line as a row's own text: compact's 6 px, then the 1 px line.
    const terms = screen.getByText('matched tide')
    const ruled = terms.parentElement!.parentElement!
    await expect(box(ruled).bottom - box(terms).bottom).toBeCloseTo(7, 0)
  },
}

const LONG_LABEL =
  'The brass key to the drowned archive that nobody at the west gate will admit to losing'

/** The tag belongs to the name: right after a short one, and whole beside a long one that wraps. */
export const TheTagFollowsTheName: Story = {
  globals: PHONE,
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label="Brass key" tag="held" tokens={20} />
      <GroupRow label={LONG_LABEL} tag="held" tokens={20} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const parts = ['Brass key', LONG_LABEL].map((label) => {
      const [, name, tag, figure] = Array.from(rowOf(label).children)
      return { row: rowOf(label), name: box(name!), tag: box(tag!), figure: box(figure!) }
    })
    for (const { row, name, tag, figure } of parts) {
      await expect(tag.left - name.right).toBeCloseTo(8, 0)
      await expect(tag.right).toBeLessThanOrEqual(figure.left - 8)
      await expect(box(row).right - figure.right).toBeCloseTo(12, 0)
    }
    const [short, long] = parts
    await expect(short!.figure.left - short!.tag.right).toBeGreaterThan(100)
    await expect(long!.name.height).toBeGreaterThan(short!.name.height)
    await expect(long!.tag.width).toBeCloseTo(short!.tag.width, 1)
  },
}

const LONG_GROUP = 'Active and in-scene entities of the drowned archive at the west gate (12)'

/** Else a group's label would start left of the plain rows' beside it. */
export const AWrappingLabelLeavesTheChevronItsWidth: Story = {
  globals: PHONE,
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label={LONG_GROUP} tokens={1320} onToggle={() => {}} />
      <GroupRow label={LONG_LABEL} tokens={20} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const [group, plain] = [LONG_GROUP, LONG_LABEL].map((label) => screen.getByText(label))
    await expect(box(group!).height).toBeGreaterThan(30)
    await expect(box(rowOf(LONG_GROUP).querySelector('svg')!).width).toBe(16)
    await expect(box(group!).left).toBe(box(plain!).left)
  },
}

/** Compact, so only the phone floor makes 44 px. */
export const PhoneTapTarget: Story = {
  globals: { ...PHONE, density: 'compact' },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(box(group()).height).toBeGreaterThanOrEqual(44)
    for (const figure of screen.getAllByTestId('probe-group-tokens')) {
      const row = figure.closest<HTMLElement>('[data-testid="probe-group-row"]')!
      await expect(box(figure).right).toBeLessThanOrEqual(box(row).right)
    }
  },
}
