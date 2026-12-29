import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'

import { DiffCountsLine, DiffLine } from './diff-line'
import { SimulateStatus } from './simulate-status'
import { box } from '../../stories/row-frame'
import { button, WAIT } from '../../stories/tab-plays'

const NO_DIFFERENCES = 'No differences. These are the captured values.'
const NOTHING = { seated: 0, dropped: 0, changed: 0 }
const EDIT = 'Apply an edit'

const meta: Meta<typeof DiffLine> = {
  title: 'Compounds/Diagnostics/Probe/DiffLine',
  component: DiffLine,
  parameters: { layout: 'padded' },
  args: { edited: true, badValue: false, counts: NOTHING, approximate: [], refused: [] },
  // In its region, which speaks for it.
  render: (diff) => <SimulateStatus says={{ kind: 'diff', diff }} />,
}

export default meta
type Story = StoryObj<typeof DiffLine>

const line = () => screen.getByTestId('probe-diff-line')
const region = () => screen.getByRole('status')

/** What it draws, a non-breaking space read as a space. */
const drawnWords = () => line().textContent?.replaceAll('\u00A0', ' ')

/** How many rows of the line `words` are drawn over. */
function rowsOver(words: string): number {
  const start = drawnWords()?.indexOf(words) ?? -1
  if (start < 0) throw new Error(`The line doesn't draw "${words}"`)
  const tops = new Set<number>()
  const texts = document.createTreeWalker(line(), NodeFilter.SHOW_TEXT)
  let at = 0
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    const length = text.textContent!.length
    const [from, to] = [start - at, start + words.length - at].map((end) =>
      Math.min(Math.max(end, 0), length),
    )
    at += length
    if (from === to) continue
    const range = document.createRange()
    range.setStart(text, from!)
    range.setEnd(text, to!)
    for (const { top } of Array.from(range.getClientRects())) tops.add(Math.round(top))
  }
  return tops.size
}

/** No word is broken, cut or past the line's padding. */
function expectNoWordCut(): void {
  for (const word of drawnWords()!.split(' ')) expect([word, rowsOver(word)]).toEqual([word, 1])
  const inside = box(line()).right - parseFloat(getComputedStyle(line()).paddingRight)
  for (const text of Array.from(line().children)) {
    expect(box(text).right).toBeLessThanOrEqual(inside + 0.5)
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight)
  }
}

/** What it draws and what it says, whole, so never beside the no-edit sentence. */
async function expectCounted(drawn: string, spoken: string, by = region): Promise<void> {
  await expect(drawnWords()).toBe(drawn)
  await expect(by()).toHaveAccessibleName(spoken)
  await expect(screen.queryByText(NO_DIFFERENCES, { exact: false })).toBeNull()
}

export const NoEditYet: Story = {
  args: { edited: false },
  play: async () => {
    await expect(line().textContent).toBe(NO_DIFFERENCES)
    await expect(region()).toHaveAccessibleName(NO_DIFFERENCES)
  },
}

/** The input can be out of sight, so the line says it, and doesn't deny an edit was typed. */
export const ABadValueBeforeAnyResult: Story = {
  args: { edited: false, badValue: true },
  play: async () => {
    const words = "A value can't be used. These are the captured values."
    await expectCounted(words, words)
  },
}

/** An edit that moves nothing is still an edit: three zeros, not the captured values' sentence. */
export const AnEditThatMovesNothing: Story = {
  play: async () => {
    await expectCounted(
      '+0 seated · −0 dropped · 0 changed',
      '0 newly seated, 0 newly dropped, 0 changed',
    )
  },
}

export const CountsWithTypesThatArentExact: Story = {
  args: {
    counts: { seated: 1, dropped: 2, changed: 1300 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  play: async () => {
    await expectCounted(
      "+1 seated · −2 dropped · 1,300 changed · Approximate: Lore · Can't simulate: Happenings",
      "1 newly seated, 2 newly dropped, 1,300 changed. Approximate: Lore. Can't simulate: Happenings",
    )
  },
}

/** The counts stand, said to be of an earlier result, and the types keep their names. */
export const ABadValueOverAResult: Story = {
  args: {
    badValue: true,
    counts: { seated: 1, dropped: 2, changed: 1300 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  play: async () => {
    await expectCounted(
      "+1 seated · −2 dropped · 1,300 changed · Approximate: Lore · Can't simulate: Happenings · A value can't be used, so this is an earlier result.",
      "1 newly seated, 2 newly dropped, 1,300 changed. Approximate: Lore. Can't simulate: Happenings. A value can't be used, so this is an earlier result.",
    )
  },
}

/** As Android scales it: the text and its line's height, in a width that stays. */
function scaleTexts(scale: number): void {
  for (const text of Array.from(line().children) as HTMLElement[]) {
    text.style.fontSize = `${14 * scale}px`
    text.style.lineHeight = `${20 * scale}px`
  }
}

const badValueInAPhone = (args: Story['args'], sentence: string): Story => ({
  args: { ...args, badValue: true },
  render: (props) => (
    <View testID="phone">
      <DiffLine {...props} />
    </View>
  ),
  play: async () => {
    for (const scale of [1, 1.3, 2]) {
      scaleTexts(scale)
      for (const width of [320, 344, 360, 390]) {
        screen.getByTestId('phone').style.width = `${width}px`
        expect(rowsOver(sentence)).toBeGreaterThan(0)
        expectNoWordCut()
      }
    }
  },
})

export const ABadValueFitsAPhone = badValueInAPhone(
  { edited: false },
  "A value can't be used. These are the captured values.",
)
export const ABadValueOverAResultFitsAPhone = badValueInAPhone(
  {
    counts: { seated: 100, dropped: 200, changed: 1300 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  "A value can't be used, so this is an earlier result.",
)

export const EveryTypeRefused: Story = {
  args: { refused: RETRIEVAL_TYPES },
  play: async () => {
    const types = 'Entities, Lore, Happenings, Threads, Chapter summaries'
    await expectCounted(
      `+0 seated · −0 dropped · 0 changed · Can't simulate: ${types}`,
      `0 newly seated, 0 newly dropped, 0 changed. Can't simulate: ${types}`,
    )
  },
}

/** A break falls between two items, each with the separator after it, at any phone's width. */
export const WrapsWholeItems: Story = {
  args: {
    counts: { seated: 1, dropped: 2, changed: 1300 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  render: (args) => (
    <View testID="phone">
      <DiffLine {...args} />
    </View>
  ),
  play: async () => {
    const heights = new Set<number>()
    for (let width = 320; width <= 440; width += 4) {
      screen.getByTestId('phone').style.width = `${width}px`
      for (const item of [
        '+1 seated ·',
        '−2 dropped ·',
        '1,300 changed ·',
        'Approximate: Lore ·',
        "Can't simulate: Happenings",
      ]) {
        expect([width, item, rowsOver(item)]).toEqual([width, item, 1])
      }
      expectNoWordCut()
      heights.add(box(line()).height)
    }
    // It did wrap, or no break was seen.
    await expect(heights.size).toBeGreaterThan(1)
  },
}

/** An item longer than the line breaks at its spaces, and its separator never starts a row. */
export const AnItemLongerThanTheLineWrapsInside: Story = {
  args: { approximate: RETRIEVAL_TYPES, refused: RETRIEVAL_TYPES },
  render: (args) => (
    <View testID="phone">
      <DiffLine {...args} />
    </View>
  ),
  play: async () => {
    const item = 'Approximate: Entities, Lore, Happenings, Threads, Chapter summaries'
    const rows = new Set<number>()
    // The range passes the item's full fit, wider fonts too, and the widths where it fits but its
    // separator doesn't.
    for (let width = 320; width <= 720; width += 4) {
      screen.getByTestId('phone').style.width = `${width}px`
      rows.add(rowsOver(item))
      expect([width, rowsOver('summaries ·')]).toEqual([width, 1])
      expectNoWordCut()
    }
    await expect([...rows]).toEqual([2, 1])
  },
}

/** The counts alone, whatever else the result has to say, on one line of a phone's Sheet. */
export const Compact: Story = {
  args: { counts: { seated: 1, dropped: 1, changed: 1 } },
  render: ({ counts }) => (
    <View style={{ width: 120 }}>
      <DiffCountsLine counts={counts} />
    </View>
  ),
  play: async () => {
    await expectCounted(
      '+1 seated · −1 dropped · 1 changed',
      '1 newly seated, 1 newly dropped, 1 changed',
      line,
    )
    await expect(box(line()).height).toBeCloseTo(parseFloat(getComputedStyle(line()).lineHeight), 0)
    // The whole line stands behind the Sheet and is the one that announces.
    await expect(screen.queryByRole('status')).toBeNull()
  },
}

function Edited(): ReactElement {
  const [edited, setEdited] = useState(false)
  return (
    <View>
      <Button onPress={() => setEdited(true)}>
        <Text>{EDIT}</Text>
      </Button>
      <SimulateStatus
        says={{
          kind: 'diff',
          diff: {
            edited,
            badValue: false,
            counts: edited ? { seated: 0, dropped: 2, changed: 0 } : NOTHING,
            approximate: [],
            refused: [],
          },
        }}
      />
    </View>
  )
}

/** One live region throughout: one mounted with its text would announce nothing. */
export const AnnouncesAChange: Story = {
  render: () => <Edited />,
  play: async () => {
    const before = screen.getByRole('status', { name: NO_DIFFERENCES })
    await expect(before).toHaveAttribute('aria-live', 'polite')
    await userEvent.click(button(EDIT))
    await waitFor(
      () => expect(before).toHaveAccessibleName('0 newly seated, 2 newly dropped, 0 changed'),
      WAIT,
    )
    await expect(region()).toBe(before)
  },
}
