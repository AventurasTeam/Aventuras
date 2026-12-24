import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Chip } from '@/components/ui/chip'
import { t } from '@/lib/i18n'

import { ActionIdChip } from './action-id-chip'
import { PulseDot } from './pulse-dot'
import { RowDisclosure } from './row-disclosure'
import { TurnTag } from './turn-tag'

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const SHORT_ID = '3f9a2c'
const CHIP_LABEL = 'Turn act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const SMALL_PULSE = 'Run in flight'
const MEDIUM_PULSE = 'Call in flight'

const meta: Meta<typeof ActionIdChip> = {
  title: 'Compounds/Diagnostics/HubParts',
  component: ActionIdChip,
  parameters: { layout: 'padded' },
}

export default meta
type Story = StoryObj<typeof ActionIdChip>

/** What the stylesheets give `element` for a property under `prefers-reduced-motion: reduce`. */
function underReducedMotion(
  element: Element,
  property: 'animationName' | 'transitionProperty',
): string[] {
  const values: string[] = []
  const walk = (rules: CSSRuleList, reduced: boolean) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule) {
        walk(
          rule.cssRules,
          reduced || rule.conditionText.includes('prefers-reduced-motion: reduce'),
        )
      } else if (reduced && rule instanceof CSSStyleRule && element.matches(rule.selectorText)) {
        values.push(rule.style[property])
      }
    }
  }
  for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules, false)
  return values
}

function pulseKeyframes(element: Element) {
  const effect = element.getAnimations()[0]?.effect as KeyframeEffect | undefined
  return effect
    ?.getKeyframes()
    .map(({ computedOffset, opacity, transform }) => ({ computedOffset, opacity, transform }))
}

/** The in-flight dot: 8 px for a run, 15 px for a call's status slot. */
export const PulseDotSizes: Story = {
  render: () => (
    <View className="flex-row items-center gap-4">
      <PulseDot size="sm" accessibilityLabel={SMALL_PULSE} />
      <PulseDot size="md" accessibilityLabel={MEDIUM_PULSE} />
    </View>
  ),
  play: async () => {
    const small = screen.getByRole('img', { name: SMALL_PULSE })
    const medium = screen.getByRole('img', { name: MEDIUM_PULSE })
    // offsetWidth ignores the pulse's scale transform.
    await expect(small.offsetWidth).toBe(8)
    await expect(small.offsetHeight).toBe(8)
    await expect(medium.offsetWidth).toBe(15)
    await expect(medium.offsetHeight).toBe(15)
    for (const dot of [small, medium]) {
      await expect(dot).toHaveClass('bg-fg-muted')
      const style = getComputedStyle(dot)
      await expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(8)
      await expect(style.animationName).toBe('hub-pulse')
      await expect(style.animationDuration).toBe('1.5s')
      await expect(style.animationTimingFunction).toBe('ease-in-out')
      await expect(style.animationIterationCount).toBe('infinite')
      await expect(pulseKeyframes(dot)).toEqual([
        { computedOffset: 0, opacity: '0.4', transform: 'scale(1)' },
        { computedOffset: 0.5, opacity: '1', transform: 'scale(1.05)' },
        { computedOffset: 1, opacity: '0.4', transform: 'scale(1)' },
      ])
      await expect(underReducedMotion(dot, 'animationName')).toContain('none')
    }
  },
}

/** The chevron turns over a moment, and at once under reduced motion. */
export const RowChevronUnderReducedMotion: Story = {
  render: () => (
    <RowDisclosure
      testID="row"
      expanded={false}
      onExpandedChange={() => {}}
      cells={null}
      beside={null}
      content={null}
    />
  ),
  play: async () => {
    const column = screen.getByTestId('row').querySelector('svg')!.parentElement!
    await expect(getComputedStyle(column).transitionProperty).toBe('transform')
    await expect(underReducedMotion(column, 'transitionProperty')).toContain('none')
  },
}

const pressChip = fn()

/** With `onPress`: a button (not a toggle) named by the full id, over a filled info chip. */
export const PressableActionIdChip: Story = {
  beforeEach: () => {
    pressChip.mockClear()
  },
  render: () => <ActionIdChip actionId={ACTION_ID} onPress={pressChip} />,
  play: async () => {
    const chip = screen.getByRole('button', { name: CHIP_LABEL })
    await expect(chip).not.toHaveAttribute('aria-pressed')
    const short = within(chip).getByText(SHORT_ID)
    await expect(short).toBeVisible()
    await expect(short.parentElement).toHaveClass('bg-info')
    await expect(getComputedStyle(short).fontFamily).toMatch(/monospace/)
    await userEvent.click(chip)
    await expect(pressChip).toHaveBeenCalledTimes(1)
  },
}

/** Without `onPress`: the same labelled chip, and no button. */
export const StaticActionIdChip: Story = {
  render: () => <ActionIdChip actionId={ACTION_ID} />,
  play: async () => {
    await expect(screen.queryByRole('button')).toBeNull()
    const chip = screen.getByRole('img', { name: CHIP_LABEL })
    const short = within(chip).getByText(SHORT_ID)
    await expect(short).toBeVisible()
    await expect(short.parentElement).toHaveClass('bg-info')
  },
}

/** Without an id: the dashed placeholder, never pressable. */
export const EmptyActionIdChip: Story = {
  // Compact and regular give the neighbouring padding token the same pixels as Chip's.
  globals: { density: 'comfortable' },
  render: () => (
    <View className="flex-row items-center gap-2">
      <ActionIdChip />
      {/* The geometry the placeholder has to match. */}
      <Chip tone="info">{SHORT_ID}</Chip>
    </View>
  ),
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'comfortable'))
    await expect(screen.queryByRole('button')).toBeNull()
    const box = screen.getByRole('img', { name: 'No turn' })
    await expect(within(box).getByText('—')).toBeVisible()
    await expect(getComputedStyle(box).borderTopStyle).toBe('dashed')
    const chip = screen.getByText(SHORT_ID).parentElement as HTMLElement
    await expect(box.offsetHeight).toBe(chip.offsetHeight)
    for (const property of ['paddingLeft', 'borderTopWidth', 'borderTopLeftRadius'] as const) {
      await expect(getComputedStyle(box)[property]).toBe(getComputedStyle(chip)[property])
    }

    // Held by `pnpm typecheck`: the placeholder would drop a press silently.
    // @ts-expect-error `onPress` needs an `actionId`.
    const pressable: ComponentProps<typeof ActionIdChip> = { onPress: () => {} }
    await expect(pressable.actionId).toBeUndefined()
  },
}

const clearTag = fn()

/** The Turn tag reads the short id; its × calls `onClear` once, and its body clears nothing. */
export const TurnTagClears: Story = {
  beforeEach: () => {
    clearTag.mockClear()
  },
  render: () => <TurnTag actionId={ACTION_ID} onClear={clearTag} />,
  play: async () => {
    const label = screen.getByText('Turn: 3f9a2c')
    await expect(label).toBeVisible()
    await expect(label.parentElement).toHaveClass('bg-accent')
    // The × is the tag's one control: it has to show on the accent fill.
    const remove = screen.getByRole('button', { name: t('common:tag.remove') })
    const glyph = remove.querySelector('path') as SVGPathElement
    await expect(getComputedStyle(glyph).stroke).toBe(getComputedStyle(label).color)
    await userEvent.click(label)
    await expect(clearTag).not.toHaveBeenCalled()
    await userEvent.click(remove)
    await expect(clearTag).toHaveBeenCalledTimes(1)
  },
}
