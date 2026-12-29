import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { expectInsetFocusRing } from '@/components/ui/focus-ring-probe'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { PROBE_VIEW_DEFAULTS } from '@/lib/stores'

import { isExpanded, keywordKey, toggleExpanded } from './expanded'
import type { KeywordMatchLine } from './keyword-matches'
import { KeywordMatchesBlock } from './keyword-matches-block'
import { box } from '../../stories/row-frame'
import { PHONE, WAIT } from '../../stories/tab-plays'

const LINES: readonly KeywordMatchLine[] = [
  {
    key: '0:en_gate',
    name: 'The Raven Gate',
    seated: true,
    tokens: 130,
    priority: 30,
    terms: ['raven', 'gate'],
  },
  {
    key: '1:en_hall',
    name: 'The flooded hall',
    seated: false,
    tokens: 1210,
    priority: 10,
    terms: ['hall'],
  },
  {
    key: '2:en_crypt',
    name: 'The crypt',
    seated: true,
    tokens: 40,
    priority: 90,
    terms: ['crypt'],
  },
]

const LONG_TERMS = [
  'the drowned archive of the lower city',
  'keeper of the tide-worn ledgers',
  'the long and disputed flood accord',
  'house eldrin succession',
  'the-unbroken-name-of-a-place-nobody-ever-shortens',
]

const LONG_LINE: KeywordMatchLine = {
  key: '0:en_archive',
  name: 'The drowned archive',
  seated: false,
  tokens: 900,
  priority: 50,
  terms: LONG_TERMS,
}

type HarnessProps = {
  lines: readonly KeywordMatchLine[]
  inCapture?: boolean
  /** The block's own. Default: the page's, less its inset. */
  width?: number
}

function Harness({ lines, inCapture, width }: HarnessProps) {
  const [view, setView] = useState(PROBE_VIEW_DEFAULTS)
  const key = keywordKey('entities')
  return (
    <View className="min-h-screen bg-bg-base p-4">
      <TierMark />
      <View style={{ width }}>
        <KeywordMatchesBlock
          lines={lines}
          inCapture={inCapture}
          open={isExpanded(view, key)}
          onToggle={() => setView(toggleExpanded(view, key))}
        />
      </View>
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Probe/KeywordMatchesBlock',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  args: { lines: LINES },
}

export default meta
type Story = StoryObj<typeof Harness>

const findToggle = () => screen.findByRole('button', { name: 'Keyword matches' }, WAIT)

async function open(): Promise<void> {
  const toggle = await findToggle()
  await userEvent.click(toggle)
  await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'), WAIT)
}

/** A match's whole line: its name is a text of its own inside it. */
const lineOf = (name: string): HTMLElement => screen.getByText(name).parentElement!

/** Where each word is drawn: a clipped element's own box would hide one that runs out of it. */
function wordsOf(element: Element): DOMRect[] {
  const drawn: DOMRect[] = []
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    for (const word of text.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange()
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      drawn.push(...Array.from(range.getClientRects()))
    }
  }
  return drawn
}

/** The count is the toggle's description: in its name, it would rename the toggle as it changes. */
export const ClosedWithItsSummary: Story = {
  play: async () => {
    const toggle = await findToggle()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toHaveAccessibleDescription('2 seated · 1 cut')
    await expect(screen.getByText('2 seated · 1 cut')).toBeVisible()
    await expect(screen.queryByText('The Raven Gate')).toBeNull()
  },
}

export const ShowsKeyboardFocus: Story = {
  play: async () => {
    const toggle = await findToggle()
    await expectInsetFocusRing(toggle)
    // The box's corners: square ones would cross its border.
    await expect(getComputedStyle(toggle).borderBottomLeftRadius).not.toBe('0px')
    await userEvent.click(toggle)
    await waitFor(() => expect(getComputedStyle(toggle).borderBottomLeftRadius).toBe('0px'), WAIT)
    await expect(getComputedStyle(toggle).borderTopLeftRadius).not.toBe('0px')
  },
}

/** Each match in the order it came, its state in words and, when cut, muted as well. */
export const OpensToEachMatch: Story = {
  play: async () => {
    await open()
    const lines = Array.from(lineOf('The Raven Gate').parentElement!.children)
    await expect(lines.map((line) => line.textContent)).toEqual([
      'The Raven Gate · seated · 130 tokens · priority 30 · raven, gate',
      'The flooded hall · cut by the keyword budget · 1,210 tokens · priority 10 · hall',
      'The crypt · seated · 40 tokens · priority 90 · crypt',
    ])
    const [seated, cut] = lines
    await expect(seated).toHaveClass('text-fg-primary')
    await expect(cut).toHaveClass('text-fg-muted')
    await expect(screen.getByText('The flooded hall')).toHaveClass('text-fg-muted')
    await expect(getComputedStyle(cut!).color).not.toBe(getComputedStyle(seated!).color)

    await userEvent.click(await findToggle())
    await waitFor(() => expect(screen.queryByText('The Raven Gate')).toBeNull(), WAIT)
  },
}

export const OneTokenIsSingular: Story = {
  args: { lines: [{ ...LINES[2]!, tokens: 1 }] },
  play: async () => {
    await open()
    await expect(lineOf('The crypt').textContent).toBe(
      'The crypt · seated · 1 token · priority 90 · crypt',
    )
  },
}

/** A count of zero is left out of the summary. */
export const OneMatchCut: Story = {
  args: { lines: [LONG_LINE] },
  play: async () => {
    await findToggle()
    await expect(screen.getByText('1 cut')).toBeVisible()
    await expect(screen.queryByText(/seated/)).toBeNull()
  },
}

export const OneMatchSeated: Story = {
  args: { lines: [LINES[0]!] },
  play: async () => {
    await findToggle()
    await expect(screen.getByText('1 seated')).toBeVisible()
    await expect(screen.queryByText(/cut/)).toBeNull()
  },
}

export const NothingWithNoMatch: Story = {
  args: { lines: [] },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.queryByRole('button')).toBeNull()
    await expect(screen.queryByText('Keyword matches')).toBeNull()
  },
}

// A section's inset, both sides.
const SECTION_INSET = 24

/** A refused type's heading leaves the count its room: whole, not cut to an ellipsis. */
const countFits = (
  screenWidth: number,
  count: string,
  lines: readonly KeywordMatchLine[],
): Story => ({
  globals: PHONE,
  args: { lines, inCapture: true, width: screenWidth - SECTION_INSET },
  play: async () => {
    await waitForTier('phone', WAIT)
    const drawn = await screen.findByText(count, {}, WAIT)
    await expect(drawn.clientWidth).toBeGreaterThan(0)
    await expect(drawn.scrollWidth).toBeLessThanOrEqual(drawn.clientWidth)
    await expect(screen.getByRole('button', { name: 'Captured matches' })).toBeVisible()
  },
})

export const CapturedCountFitsAt360 = countFits(360, '2 seated · 1 cut', LINES)
export const CapturedCountFitsAt320 = countFits(
  320,
  '8 seated',
  Array.from({ length: 8 }, (_, index) => ({ ...LINES[0]!, key: `${index}:en_gate` })),
)

/** Compact, so only the phone floor makes 44 px. */
export const LongTermsWrapOnANarrowPhone: Story = {
  globals: { ...PHONE, density: 'compact' },
  args: { lines: [LONG_LINE] },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    await expect(window.innerWidth).toBe(320)
    const toggle = await findToggle()
    await expect(box(toggle).height).toBeGreaterThanOrEqual(44)

    await open()
    const line = lineOf('The drowned archive')
    await expect(line).toHaveTextContent(LONG_TERMS.join(', '))
    const words = wordsOf(line)
    await expect(new Set(words.map(({ top }) => Math.round(top))).size).toBeGreaterThan(1)
    for (const { right } of [box(line), ...words]) {
      await expect(right).toBeLessThanOrEqual(box(toggle).right)
    }
    await expect(box(toggle).right).toBeLessThanOrEqual(window.innerWidth)
    const { scrollWidth, clientWidth } = document.documentElement
    await expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
  },
}
