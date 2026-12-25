import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

import { FOCUS_TINT_MS, FocusTint } from './focus-tint'
import { box, isBefore } from '../stories/row-frame'

// CI runs plays several times slower than local.
const WAIT = { timeout: 5000 }
const TOGGLE = 'Toggle the tint'
const pressRow = fn()

function Harness() {
  const [active, setActive] = useState(false)
  return (
    <View className="w-96 gap-4 p-4">
      <Button onPress={() => setActive(!active)}>
        <Text>{TOGGLE}</Text>
      </Button>
      <FocusTint active={active}>
        <Pressable role="button" onPress={pressRow} className="px-3 py-2">
          <Text>Entity · Kael</Text>
        </Pressable>
      </FocusTint>
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/FocusTint',
  component: Harness,
  parameters: { layout: 'padded' },
  beforeEach: () => {
    pressRow.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const row = () => screen.getByRole('button', { name: 'Entity · Kael' })
const queryLayer = () => screen.queryByTestId('diagnostics-focus-tint')
const toggle = () => userEvent.click(screen.getByRole('button', { name: TOGGLE }))

/** The layer, with its fade held where a play seeks it. */
async function heldLayer(): Promise<{ layer: HTMLElement; opacityAt: (ms: number) => number }> {
  const layer = await screen.findByTestId('diagnostics-focus-tint', undefined, WAIT)
  const fade = layer.getAnimations()[0]
  if (fade === undefined) throw new Error('the layer has no animation')
  fade.pause()
  const opacityAt = (ms: number) => {
    fade.currentTime = ms
    return Number(getComputedStyle(layer).opacity)
  }
  return { layer, opacityAt }
}

/** One fade from the full tint to clear, over the whole row and behind it. */
export const FadesOnceBehindTheRow: Story = {
  play: async () => {
    await expect(queryLayer()).toBeNull()
    const before = row()
    await toggle()
    const { layer, opacityAt } = await heldLayer()

    const style = getComputedStyle(layer)
    await expect(FOCUS_TINT_MS).toBe(1500)
    await expect(style.animationName).toBe('hub-tint')
    await expect(style.animationDuration).toBe('1.5s')
    await expect(style.animationTimingFunction).toBe('ease-out')
    await expect(style.animationIterationCount).toBe('1')
    await expect(layer).toHaveClass('bg-selection-bg')
    await expect(opacityAt(0)).toBe(1)
    const half = opacityAt(750)
    await expect(half).toBeGreaterThan(0)
    await expect(half).toBeLessThan(0.5)

    // The same node: a remount would drop the row's focus and its open viewer.
    await expect(row()).toBe(before)
    const place = (element: Element) => {
      const { left, top, width, height } = box(element)
      return [left, top, width, height]
    }
    await expect(place(layer)).toEqual(place(before))
    await expect(isBefore(layer, before)).toBe(true)
    await expect(style.pointerEvents).toBe('none')
    const { left, top, width, height } = box(before)
    const hit = document.elementFromPoint(left + width / 2, top + height / 2)
    await expect(before.contains(hit)).toBe(true)
    await userEvent.click(before)
    await expect(pressRow).toHaveBeenCalledTimes(1)
  },
}

/** Clear once the fade ends, though the layer stays until its host lets go. */
export const RestsClear: Story = {
  play: async () => {
    await toggle()
    const layer = await screen.findByTestId('diagnostics-focus-tint', undefined, WAIT)
    layer.getAnimations()[0]?.finish()
    await expect(getComputedStyle(layer).opacity).toBe('0')

    const before = row()
    await toggle()
    await waitFor(() => expect(queryLayer()).toBeNull(), WAIT)
    await expect(row()).toBe(before)
  },
}

/** A dark theme starts at its own share: full strength there reads as a selected row. */
export const StartsAtTheDarkThemesShare: Story = {
  globals: { theme: 'default-dark' },
  play: async () => {
    await waitFor(
      () => expect(document.documentElement).toHaveAttribute('data-theme', 'default-dark'),
      WAIT,
    )
    await toggle()
    const { opacityAt } = await heldLayer()
    await expect(opacityAt(0)).toBeCloseTo(0.22, 5)
  },
}

/** An opacity fade stays under reduced motion: the signal carries through. */
export const NotGatedByReducedMotion: Story = {
  play: async () => {
    await toggle()
    const layer = await screen.findByTestId('diagnostics-focus-tint', undefined, WAIT)
    await expect(layer.className).not.toMatch(/motion-reduce/)
  },
}
