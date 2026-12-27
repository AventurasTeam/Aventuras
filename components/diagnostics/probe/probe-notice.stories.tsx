import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ReactElement } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { webEnterProps } from '@/lib/keyboard'

import { ProbeNotice } from './probe-notice'

const meta: Meta<typeof ProbeNotice> = {
  title: 'Compounds/Diagnostics/ProbeNotice',
  component: ProbeNotice,
  parameters: { layout: 'padded' },
}

export default meta
type Story = StoryObj<typeof ProbeNotice>

const openLogs = fn()
const openCalls = fn()

function Sentence({
  before,
  link,
  after,
  open,
}: {
  before: string
  link: string
  after: string
  open: () => void
}): ReactElement {
  return (
    <Text size="sm" className="text-fg-primary">
      {before}
      <Text
        size="sm"
        accessibilityRole="link"
        onPress={open}
        {...webEnterProps(open)}
        className="text-fg-primary underline"
      >
        {link}
      </Text>
      {after}
    </Text>
  )
}

const colourOf = (element: Element): string => getComputedStyle(element).color

/** A theme variable in the form computed styles report it. */
function themeColour(variable: string, host: Element): string {
  const swatch = document.createElement('span')
  swatch.style.color = `var(${variable})`
  host.append(swatch)
  const colour = colourOf(swatch)
  swatch.remove()
  return colour
}

/** Its content is children, so a sentence can hold a link; the notice adds no button. */
export const BothTonesWithALink: Story = {
  render: () => (
    <View className="gap-3 bg-bg-base p-3">
      <Text>Primary text</Text>
      <View testID="warning">
        <ProbeNotice tone="warning">
          <Sentence
            before="The last 3 captures couldn't be saved. The "
            link="Logs"
            after=" tab has the errors."
            open={openLogs}
          />
        </ProbeNotice>
      </View>
      <View testID="danger">
        <ProbeNotice tone="danger">
          <Text size="sm" className="font-medium text-fg-primary">
            Retrieval failed at capture time.
          </Text>
          <Sentence before="The " link="Call log" after=" has the request." open={openCalls} />
        </ProbeNotice>
      </View>
    </View>
  ),
  play: async () => {
    openLogs.mockClear()
    openCalls.mockClear()
    const primary = colourOf(await screen.findByText('Primary text'))

    const warning = within(screen.getByTestId('warning'))
    const logs = warning.getByRole('link', { name: 'Logs' })
    await userEvent.click(logs)
    await expect(openLogs).toHaveBeenCalledTimes(1)
    await expect(colourOf(logs)).toBe(primary)
    await expect(warning.queryByRole('button')).toBeNull()

    const danger = within(screen.getByTestId('danger'))
    const calls = danger.getByRole('link', { name: 'Call log' })
    await userEvent.click(calls)
    await expect(openCalls).toHaveBeenCalledTimes(1)
    calls.focus()
    await userEvent.keyboard('{Enter}')
    await expect(openCalls).toHaveBeenCalledTimes(2)
    await expect(colourOf(danger.getByText('Retrieval failed at capture time.'))).toBe(primary)
    await expect(danger.queryByRole('button')).toBeNull()

    // Neither press reached the other's link.
    await expect(openLogs).toHaveBeenCalledTimes(1)

    // The contrast cases hold for the tone's own mark, on 12% of its own fill over the whole notice.
    for (const [tone, variable, ink] of [
      ['warning', '--warning', '--warning-text'],
      ['danger', '--danger', '--danger-text'],
    ]) {
      const host = screen.getByTestId(tone)
      const found = host.querySelector<HTMLElement>('div[aria-hidden="true"]')
      await expect(found).not.toBeNull()
      const tint = found as HTMLElement
      const notice = tint.parentElement as HTMLElement
      await expect(tint).toBeVisible()
      await expect([tint.offsetWidth, tint.offsetHeight]).toEqual([
        notice.clientWidth,
        notice.clientHeight,
      ])
      await expect(getComputedStyle(tint).opacity).toBe('0.12')
      await expect(getComputedStyle(tint).backgroundColor).toBe(themeColour(variable, host))
      await expect(colourOf(host.querySelector('svg')!)).toBe(themeColour(ink, host))
    }
  },
}

/** A bare string takes the notice's text style, and the glyph is hidden from a screen reader. */
export const BareStrings: Story = {
  render: () => (
    <View className="gap-3 bg-bg-raised p-3">
      <Text>Primary text</Text>
      <Text size="sm">Small text</Text>
      <ProbeNotice tone="warning">A warning.</ProbeNotice>
      <ProbeNotice tone="danger">A failure.</ProbeNotice>
    </View>
  ),
  play: async ({ canvasElement }) => {
    const primary = colourOf(await screen.findByText('Primary text'))
    const small = getComputedStyle(screen.getByText('Small text')).fontSize
    for (const text of ['A warning.', 'A failure.']) {
      await expect(colourOf(screen.getByText(text))).toBe(primary)
      await expect(getComputedStyle(screen.getByText(text)).fontSize).toBe(small)
    }
    await expect(screen.queryByRole('img')).toBeNull()
    const glyphs = Array.from(canvasElement.querySelectorAll('svg'))
    await expect(glyphs.map((glyph) => glyph.getAttribute('aria-hidden'))).toEqual(['true', 'true'])
  },
}
