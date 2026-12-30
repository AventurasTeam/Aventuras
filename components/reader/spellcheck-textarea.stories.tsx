import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { Lint } from 'harper.js'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, waitFor } from 'storybook/test'

import { SpellcheckTextarea } from './spellcheck-textarea'

// Real Lint instances only exist inside harper's WASM linter; stories fake the
// three methods the component reads.
function fakeLint(start: number, end: number, message: string, replacement?: string): Lint {
  return {
    span: () => ({ start, end }),
    message: () => message,
    suggestions: () => (replacement != null ? [{ get_replacement_text: () => replacement }] : []),
  } as unknown as Lint
}

const SAMPLE_TEXT = 'The quick brwn fox jumps over teh lazy dog, wagging it’s tail.'

const SAMPLE_LINTS: Lint[] = [
  fakeLint(10, 14, 'Possible spelling mistake.', 'brown'),
  fakeLint(30, 33, 'Possible spelling mistake.', 'the'),
  fakeLint(53, 57, 'Use the possessive “its” here.', 'its'),
]

const meta: Meta<typeof SpellcheckTextarea> = {
  title: 'Compounds/Reader/SpellcheckTextarea',
  component: SpellcheckTextarea,
  parameters: { layout: 'padded' },
}

export default meta
type Story = StoryObj<typeof meta>

function EditableDemo({ lints, text = SAMPLE_TEXT }: { lints: Lint[]; text?: string }) {
  const [value, setValue] = useState(text)
  return (
    <View className="max-w-xl">
      <SpellcheckTextarea value={value} onChangeText={setValue} lints={lints} />
    </View>
  )
}

export const WithLints: Story = { render: () => <EditableDemo lints={SAMPLE_LINTS} /> }

export const Clean: Story = { render: () => <EditableDemo lints={[]} /> }

// The underline overlay duplicates the whole draft on top of the input, so it
// must exist only when it has an underline to draw. Native holds the no-lint
// state permanently (harper can't run on Hermes), and there the duplicate showed
// through as doubled glyphs.
function countMirrorsOf(canvasElement: HTMLElement, text: string): number {
  return Array.from(canvasElement.querySelectorAll('span')).filter(
    (el) => el.children.length === 0 && (el.textContent ?? '').includes(text),
  ).length
}

export const CleanDraftRendersNoOverlay: Story = {
  render: () => <EditableDemo lints={[]} />,
  play: ({ canvasElement }) => {
    const textarea = canvasElement.querySelector('textarea')
    expect(textarea?.value).toBe(SAMPLE_TEXT)
    expect(countMirrorsOf(canvasElement, 'quick')).toBe(0)
  },
}

export const LintedDraftRendersOverlay: Story = {
  render: () => <EditableDemo lints={SAMPLE_LINTS} />,
  play: ({ canvasElement }) => {
    // 'brwn' is a lint span, so the overlay must carry it as its own node.
    expect(countMirrorsOf(canvasElement, 'brwn')).toBeGreaterThan(0)
  },
}

function mirrorOf(canvasElement: HTMLElement, text: string): HTMLElement {
  const span = Array.from(canvasElement.querySelectorAll('span')).find(
    (el) => el.children.length === 0 && (el.textContent ?? '').includes(text),
  )
  if (span == null) throw new Error(`no overlay span for ${text}`)
  return span
}

function topmostAtCenterOf(el: HTMLElement): Element | null {
  const box = el.getBoundingClientRect()
  return document.elementFromPoint(
    Math.floor(box.left + box.width / 2),
    Math.floor(box.top + box.height / 2),
  )
}

// The overlay covers the whole input: plain text must let the click reach the textarea,
// while an underlined span takes it.
export const LintedDraftLeavesTextareaClickable: Story = {
  render: () => <EditableDemo lints={SAMPLE_LINTS} />,
  play: ({ canvasElement }) => {
    const textarea = canvasElement.querySelector('textarea')
    expect(topmostAtCenterOf(mirrorOf(canvasElement, 'quick'))).toBe(textarea)
    const lint = mirrorOf(canvasElement, 'brwn')
    expect(topmostAtCenterOf(lint)).toBe(lint)
  },
}

const LINE_PX = 20
const LONG_TEXT = Array.from({ length: 16 }, (_, i) => `Line ${i + 1}`).join('\n')
const LINE_9 = LONG_TEXT.indexOf('Line 9')

/** A draft of over ten lines scrolls inside the field; each underline stays under its word. */
export const UnderlinesFollowTheFieldsScroll: Story = {
  render: () => (
    <EditableDemo
      text={LONG_TEXT}
      lints={[fakeLint(LINE_9, LINE_9 + 6, 'Possible spelling mistake.')]}
    />
  ),
  play: async ({ canvasElement }) => {
    const field = canvasElement.querySelector('textarea')
    if (field == null) throw new Error('no field')
    const lint = mirrorOf(canvasElement, 'Line 9')
    const lineOf = (el: HTMLElement) =>
      Math.ceil((el.getBoundingClientRect().top - field.getBoundingClientRect().top) / LINE_PX)
    expect(lineOf(lint)).toBe(9)
    field.scrollTop = 5 * LINE_PX
    await waitFor(() => expect(lineOf(lint)).toBe(4))
  },
}
