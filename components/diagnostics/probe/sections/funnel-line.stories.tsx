import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'

import type { FunnelFigures } from './funnel'
import { FunnelLine } from './funnel-line'
import { box } from '../../stories/row-frame'
import { PHONE, WAIT } from '../../stories/tab-plays'

const FIGURES: FunnelFigures = {
  pool: 1248,
  kept: 200,
  aboveThreshold: 4,
  seated: 4,
  byKeyword: 0,
  tokensUsed: 705,
  budget: 1500,
  skipped: 0,
  stale: 0,
}

const EVERY_PART: FunnelFigures = { ...FIGURES, seated: 5, byKeyword: 1, skipped: 2, stale: 3 }

const meta: Meta<typeof FunnelLine> = {
  title: 'Compounds/Diagnostics/Probe/FunnelLine',
  component: FunnelLine,
  parameters: { layout: 'fullscreen' },
  args: { figures: FIGURES },
  render: (args) => (
    <View className="min-h-screen bg-bg-base p-4">
      <TierMark />
      <FunnelLine {...args} />
    </View>
  ),
}

export default meta
type Story = StoryObj<typeof FunnelLine>

/** The stages and the tokens on one line, with no part that would say zero. */
export const Plain: Story = {
  play: async () => {
    const stages = await screen.findByText(
      'pool 1,248 → kept 200 → above threshold 4 → seated 4',
      {},
      WAIT,
    )
    const spent = screen.getByText('705 of 1,500 tokens')
    await expect(box(spent).top).toBe(box(stages).top)
    for (const absent of [/by keyword/, /skipped/, /no fresh embedding/]) {
      await expect(screen.queryByText(absent)).toBeNull()
    }
  },
}

export const EveryPart: Story = {
  args: { figures: EVERY_PART },
  play: async () => {
    await expect(
      await screen.findByText(
        'pool 1,248 → kept 200 → above threshold 4 → seated 5 (1 by keyword)',
        {},
        WAIT,
      ),
    ).toBeVisible()
    await expect(
      screen.getByText(
        '705 of 1,500 tokens · 2 skipped for budget · 3 left out, no fresh embedding',
      ),
    ).toBeVisible()
  },
}

export const SkippedAlone: Story = {
  args: { figures: { ...FIGURES, skipped: 2 } },
  play: async () => {
    await expect(
      await screen.findByText('705 of 1,500 tokens · 2 skipped for budget', {}, WAIT),
    ).toBeVisible()
  },
}

export const StaleAlone: Story = {
  args: { figures: { ...FIGURES, stale: 3 } },
  play: async () => {
    await expect(
      await screen.findByText('705 of 1,500 tokens · 3 left out, no fresh embedding', {}, WAIT),
    ).toBeVisible()
  },
}

/** Seats an edit leaves over their budget are drawn as they are. */
export const OverItsBudget: Story = {
  args: { figures: { ...FIGURES, tokensUsed: 17, budget: 1 } },
  play: async () => {
    await expect(await screen.findByText('17 of 1 tokens', {}, WAIT)).toBeVisible()
  },
}

/** The drawn line that a screen reader hears as `name`. */
const spokenAs = (name: string) => screen.findByRole('img', { name }, WAIT)

/** A capture written under a bad budget holds neither figure. */
export const MissingFigures: Story = {
  args: { figures: { ...FIGURES, tokensUsed: null, budget: null, skipped: 2 } },
  play: async () => {
    const line = await spokenAs('not recorded of not recorded tokens · 2 skipped for budget')
    await expect(line).toHaveTextContent('– of – tokens · 2 skipped for budget')
    await expect(screen.getByText(/^pool 1,248/)).not.toHaveAttribute('aria-label')
  },
}

export const BudgetAloneMissing: Story = {
  args: { figures: { ...FIGURES, budget: null } },
  play: async () => {
    const line = await spokenAs('705 of not recorded tokens')
    await expect(line).toHaveTextContent('705 of – tokens')
  },
}

export const SpentAloneMissing: Story = {
  args: { figures: { ...FIGURES, tokensUsed: null } },
  play: async () => {
    const line = await spokenAs('not recorded of 1,500 tokens')
    await expect(line).toHaveTextContent('– of 1,500 tokens')
  },
}

/** A negative figure is a figure: drawn as it is, and named by its own text. */
export const NegativeFigures: Story = {
  args: { figures: { ...FIGURES, tokensUsed: -7, budget: -5 } },
  play: async () => {
    const line = await screen.findByText('-7 of -5 tokens', {}, WAIT)
    await expect(line).not.toHaveAttribute('aria-label')
    await expect(screen.queryByRole('img')).toBeNull()
  },
}

function Repairable() {
  const [figures, setFigures] = useState<FunnelFigures>({ ...FIGURES, budget: null })
  return (
    <View className="bg-bg-base p-4">
      <Button onPress={() => setFigures(FIGURES)}>
        <Text>Fill the budget in</Text>
      </Button>
      <FunnelLine figures={figures} />
    </View>
  )
}

/** Android keeps a label its view no longer has, so the filled-in line takes a new one. */
export const AFilledFigureDropsTheName: Story = {
  render: () => <Repairable />,
  play: async () => {
    const before = await spokenAs('705 of not recorded tokens')
    await userEvent.click(screen.getByRole('button', { name: 'Fill the budget in' }))
    const after = await screen.findByText('705 of 1,500 tokens', {}, WAIT)
    await expect(after).not.toHaveAttribute('aria-label')
    await expect(after).not.toBe(before)
  },
}

/** Where each word is drawn: a clipped element's own box would hide one that runs out of it. */
function words(element: Element): DOMRect[] {
  const text = element.firstChild!
  return Array.from(text.textContent!.matchAll(/\S+/g), (word) => {
    const range = document.createRange()
    range.setStart(text, word.index)
    range.setEnd(text, word.index + word[0].length)
    return range.getBoundingClientRect()
  })
}

export const WrapsOnANarrowPhone: Story = {
  globals: PHONE,
  args: { figures: EVERY_PART },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(window.innerWidth).toBe(320)
    const stages = screen.getByText(/^pool 1,248/)
    const spent = screen.getByText(/^705 of/)
    await expect(box(spent).top).toBeGreaterThanOrEqual(box(stages).bottom)
    for (const part of [stages, spent]) {
      // The frame pads each side by 16.
      for (const { right } of [box(part), ...words(part)]) {
        await expect(right).toBeLessThanOrEqual(304)
      }
    }
    const { scrollWidth, clientWidth } = document.documentElement
    await expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
  },
}
