import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'

import { Button } from './button'
import { Slider, type SliderProps } from './slider'
import { Text } from './text'

const TEMPERATURE = 'Temperature'
const MAX_OUTPUT = 'Max output'
const DEFAULT_HINT = 'Provider default'
const RESET = 'Reset'
const REASON = 'Not sent to this model'

const TEMPERATURE_ARGS = {
  label: TEMPERATURE,
  min: 0,
  max: 2,
  step: 0.05,
  placeholder: DEFAULT_HINT,
}
const MAX_OUTPUT_ARGS = {
  label: MAX_OUTPUT,
  min: 256,
  max: 32768,
  step: 256,
  allowPastRange: true,
  placeholder: DEFAULT_HINT,
}

type ControlledProps = SliderProps & {
  /** Adds Reset, which puts the value back while the input keeps focus, as native Discard does. */
  resettable?: boolean
}

// Holds the value as a host form does, and reports each change to the story's spy.
function Controlled({ resettable = false, ...props }: ControlledProps) {
  const [value, setValue] = useState(props.value)
  return (
    <View className="w-full max-w-xl gap-2">
      <TierMark />
      <Slider
        {...props}
        value={value}
        onValueChange={(next) => {
          setValue(next)
          props.onValueChange(next)
        }}
      />
      {resettable ? (
        <Button variant="secondary" onPress={() => setValue(props.value)}>
          <Text>{RESET}</Text>
        </Button>
      ) : null}
    </View>
  )
}

const meta: Meta<typeof Slider> = {
  title: 'Primitives/Slider',
  component: Slider,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { onValueChange: fn() },
  render: (args) => <Controlled {...args} />,
}

export default meta
type Story = StoryObj<typeof Slider>

const markText = () => t('common:slider.custom')

function fitsInInput(input: HTMLInputElement): boolean {
  const style = getComputedStyle(input)
  const context = document.createElement('canvas').getContext('2d')
  if (context == null) throw new Error('no 2d canvas context')
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  return context.measureText(input.value).width <= room
}

type RoleQueries = { getByRole: (role: string, options: { name: string }) => HTMLElement }

const textbox = (canvas: RoleQueries, name: string) =>
  canvas.getByRole('textbox', { name }) as HTMLInputElement
const track = (canvas: RoleQueries, name: string) =>
  canvas.getByRole('slider', { name }) as HTMLInputElement
const hiddenFromReaders = (element: HTMLElement) => element.closest('[aria-hidden="true"]') !== null

export const InRange: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas }) => {
    await expect(textbox(canvas, TEMPERATURE)).toHaveValue('0.7')
    await expect(track(canvas, TEMPERATURE).value).toBe('0.7')
    await expect(track(canvas, TEMPERATURE)).toHaveAttribute('aria-valuetext', '0.7')
    await expect(canvas.getByText(markText())).not.toBeVisible()
    await expect(hiddenFromReaders(canvas.getByText(markText()))).toBe(true)
  },
}

export const UnsetWithPlaceholder: Story = {
  args: { ...TEMPERATURE_ARGS, value: undefined },
  play: async ({ canvas }) => {
    const input = textbox(canvas, TEMPERATURE)
    await expect(input).toHaveValue('')
    await expect(input).toHaveAttribute('placeholder', DEFAULT_HINT)
    await expect(track(canvas, TEMPERATURE).value).toBe('0')
    await expect(track(canvas, TEMPERATURE)).toHaveAttribute('aria-valuetext', DEFAULT_HINT)
  },
}

/** The track reads the value, not the placeholder, from the first edit on. */
export const TypingIntoUnsetReadsTheValue: Story = {
  args: { ...TEMPERATURE_ARGS, value: undefined },
  play: async ({ canvas }) => {
    const slider = track(canvas, TEMPERATURE)
    await userEvent.type(textbox(canvas, TEMPERATURE), '1.2')
    await waitFor(() => expect(slider).toHaveAttribute('aria-valuetext', '1.2'))
    await expect(track(canvas, TEMPERATURE)).toBe(slider)
  },
}

export const PastRangeWithMark: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 65536 },
  play: async ({ canvas }) => {
    await expect(textbox(canvas, MAX_OUTPUT)).toHaveValue('65536')
    await expect(track(canvas, MAX_OUTPUT).value).toBe('32768')
    await expect(track(canvas, MAX_OUTPUT)).toHaveAttribute('aria-valuenow', '32768')
    await expect(track(canvas, MAX_OUTPUT)).toHaveAttribute('aria-valuetext', '65536')
    await expect(canvas.getByText(markText())).toBeVisible()
    await expect(hiddenFromReaders(canvas.getByText(markText()))).toBe(false)
  },
}

/** Without past-range, a typed value past `max` holds while focused and clamps on blur. */
export const BlurClampsToMax: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await userEvent.type(input, '3')
    await expect(input).toHaveValue('3')
    input.blur()
    await waitFor(() => expect(input).toHaveValue('2'))
    await expect(args.onValueChange).toHaveBeenLastCalledWith(2)
    await expect(canvas.getByText(markText())).not.toBeVisible()
  },
}

export const Disabled: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7, disabled: true, disabledReason: REASON },
  play: async ({ canvas }) => {
    await expect(track(canvas, TEMPERATURE)).toBeDisabled()
    await expect(textbox(canvas, TEMPERATURE)).toHaveAttribute('readonly')
    await expect(canvas.getByTitle(REASON)).toBeInTheDocument()
  },
}

/** The mark appears beside the field being typed in, which keeps its node and its focus. */
export const TypingPastMaxKeepsTheValueAndShowsTheMark: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 4096 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, MAX_OUTPUT)
    const mark = canvas.getByText(markText())
    await expect(mark).not.toBeVisible()
    await userEvent.clear(input)
    await userEvent.type(input, '40000')
    await waitFor(() => expect(mark).toBeVisible())
    await expect(canvas.getByText(markText())).toBe(mark)
    await expect(textbox(canvas, MAX_OUTPUT)).toBe(input)
    await expect(document.activeElement).toBe(input)
    input.blur()
    await waitFor(() => expect(input).toHaveValue('40000'))
    await expect(args.onValueChange).toHaveBeenLastCalledWith(40000)
    await expect(track(canvas, MAX_OUTPUT).value).toBe('32768')
  },
}

export const ClearingReportsUnset: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await expect(args.onValueChange).toHaveBeenLastCalledWith(undefined)
    await expect(input).toHaveValue('')
    await expect(input).toHaveAttribute('placeholder', DEFAULT_HINT)
    input.blur()
    await waitFor(() => expect(track(canvas, TEMPERATURE).value).toBe('0'))
    await expect(input).toHaveValue('')
  },
}

/** Real key input: a dispatched key event moves no range input. A no-op outside Vitest. */
export const ArrowRightStepsTheTrack: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    track(canvas, TEMPERATURE).focus()
    await browser.userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(args.onValueChange).toHaveBeenLastCalledWith(0.75))
    await expect(textbox(canvas, TEMPERATURE)).toHaveValue('0.75')
  },
}

/** Real key input, as above: the track is in the tab order right before its input. */
export const ShiftTabReachesTheTrack: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas }) => {
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    textbox(canvas, TEMPERATURE).focus()
    await browser.userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    await expect(document.activeElement).toBe(track(canvas, TEMPERATURE))
  },
}

export const DraggingReplacesAPastRangeValue: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 65536 },
  play: async ({ canvas, args }) => {
    const mark = canvas.getByText(markText())
    await expect(mark).toBeVisible()
    fireEvent.change(track(canvas, MAX_OUTPUT), { target: { value: '8192' } })
    await waitFor(() => expect(args.onValueChange).toHaveBeenLastCalledWith(8192))
    await expect(textbox(canvas, MAX_OUTPUT)).toHaveValue('8192')
    await expect(mark).not.toBeVisible()
  },
}

/** A drag drops typed text for good: the thumb back on the value it reported shows that value. */
export const DraggingDropsTypedText: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas }) => {
    const input = textbox(canvas, TEMPERATURE)
    const slider = track(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await userEvent.type(input, '3')
    await expect(input).toHaveValue('3')
    fireEvent.change(slider, { target: { value: '1.5' } })
    await waitFor(() => expect(input).toHaveValue('1.5'))
    fireEvent.change(slider, { target: { value: '2' } })
    await waitFor(() => expect(slider).toHaveAttribute('aria-valuetext', '2'))
    await expect(input).toHaveValue('2')
  },
}

export const EnterCommitsTypedText: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await userEvent.type(input, '3')
    await expect(input).toHaveValue('3')
    // RN Web blurs the input after Enter, and a blur commits too: held off, only Enter commits.
    Object.defineProperty(input, 'blur', { value: () => undefined, configurable: true })
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(input).toHaveValue('2'))
    await expect(document.activeElement).toBe(input)
  },
}

export const CommaDecimalReadsAsDot: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await userEvent.type(input, '0,5')
    input.blur()
    await waitFor(() => expect(input).toHaveValue('0.5'))
    await expect(args.onValueChange).toHaveBeenLastCalledWith(0.5)
  },
}

export const UnparseableTextRevertsOnBlur: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.type(input, 'abc', {
      initialSelectionStart: 0,
      initialSelectionEnd: input.value.length,
    })
    await expect(input).toHaveValue('abc')
    input.blur()
    await waitFor(() => expect(input).toHaveValue('0.7'))
    await expect(args.onValueChange).not.toHaveBeenCalled()
  },
}

/** Blur over text that doesn't parse restores the value from before typing, not a parsed prefix. */
export const ParsedPrefixThenJunkRevertsOnBlur: Story = {
  args: { ...TEMPERATURE_ARGS, value: 0.7 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    await userEvent.clear(input)
    await userEvent.type(input, '0.5x')
    await expect(args.onValueChange).toHaveBeenLastCalledWith(0.5)
    input.blur()
    await waitFor(() => expect(input).toHaveValue('0.7'))
    await expect(args.onValueChange).toHaveBeenLastCalledWith(0.7)
  },
}

/** A stored value above the cap stays as stored until the user types over it. */
export const FocusWithoutTypingKeepsAValuePastMax: Story = {
  args: { ...TEMPERATURE_ARGS, max: 1, value: 1.5 },
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, TEMPERATURE)
    input.focus()
    input.blur()
    await expect(input).toHaveValue('1.5')
    await expect(args.onValueChange).not.toHaveBeenCalled()
  },
}

/** The host's value replaces typed text the input still holds, and a later blur reports nothing. */
export const HostResetReplacesTypedText: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 4096 },
  render: (args) => <Controlled {...args} resettable />,
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, MAX_OUTPUT)
    await userEvent.clear(input)
    await userEvent.type(input, '40000')
    await waitFor(() => expect(canvas.getByText(markText())).toBeVisible())
    fireEvent.click(canvas.getByRole('button', { name: RESET }))
    await waitFor(() => expect(input).toHaveValue('4096'))
    await expect(document.activeElement).toBe(input)
    await expect(canvas.getByText(markText())).not.toBeVisible()
    ;(args.onValueChange as ReturnType<typeof fn>).mockClear()
    input.blur()
    await expect(input).toHaveValue('4096')
    await expect(args.onValueChange).not.toHaveBeenCalled()
  },
}

/** After the host moves the value, blur over text that doesn't parse restores the host's value. */
export const HostResetThenJunkRevertsToTheResetValue: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 4096 },
  render: (args) => <Controlled {...args} resettable />,
  play: async ({ canvas, args }) => {
    const input = textbox(canvas, MAX_OUTPUT)
    await userEvent.clear(input)
    await userEvent.type(input, '8192')
    input.blur()
    await userEvent.clear(input)
    await userEvent.type(input, '40000')
    fireEvent.click(canvas.getByRole('button', { name: RESET }))
    await waitFor(() => expect(input).toHaveValue('4096'))
    await userEvent.type(input, 'x')
    await expect(input).toHaveValue('4096x')
    ;(args.onValueChange as ReturnType<typeof fn>).mockClear()
    input.blur()
    await waitFor(() => expect(input).toHaveValue('4096'))
    await expect(args.onValueChange).not.toHaveBeenCalled()
  },
}

/** At 1024 px and up the input is 80 px wide. */
export const DesktopWidth: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 65536 },
  globals: { viewport: { value: 'desktop' } },
  play: async ({ canvas }) => {
    await waitForTier('desktop')
    const input = textbox(canvas, MAX_OUTPUT)
    await waitFor(() => expect(input.getBoundingClientRect().width).toBe(80))
    await expect(fitsInInput(input)).toBe(true)
  },
}

export const TabletWidth: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 65536 },
  globals: { viewport: { value: 'tablet' } },
  play: async ({ canvas }) => {
    await waitForTier('tablet')
    const input = textbox(canvas, MAX_OUTPUT)
    await waitFor(() => expect(input.getBoundingClientRect().width).toBe(60))
    await expect(fitsInInput(input)).toBe(true)
  },
}

/** Five digits fit: the phone input is sized for them. */
export const PhoneWidth: Story = {
  args: { ...MAX_OUTPUT_ARGS, value: 65536 },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvas }) => {
    await waitForTier('phone')
    const input = textbox(canvas, MAX_OUTPUT)
    await waitFor(() => expect(input.getBoundingClientRect().width).toBe(60))
    await expect(fitsInInput(input)).toBe(true)
  },
}
