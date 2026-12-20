import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect } from 'storybook/test'

import { themes, useReaderFontScaleRoot } from '@/lib/themes'

import { expectThemeSelection } from './selection-probe'
import { Text } from './text'
import { Textarea } from './textarea'

const meta: Meta<typeof Textarea> = {
  title: 'Primitives/Textarea',
  component: Textarea,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  argTypes: {
    rows: { control: { type: 'number', min: 1, max: 20 } },
    maxRows: { control: { type: 'number', min: 1, max: 30 } },
    editable: { control: 'boolean' },
  },
}

export default meta
type Story = StoryObj<typeof Textarea>

export const Default: Story = {
  args: { placeholder: 'Multi-line text…', rows: 3, maxRows: 10 },
  render: (args) => (
    <View style={{ width: 360 }}>
      <Textarea {...args} />
    </View>
  ),
}

export const SelectsWithTheThemeTint: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <Textarea defaultValue="Selected text" rows={3} />
    </View>
  ),
  play: ({ canvasElement }) => {
    expectThemeSelection(canvasElement.querySelector('textarea')!)
  },
}

export const Controlled: Story = {
  render: () => {
    const [value, setValue] = useState('')
    return (
      <View style={{ width: 360 }} className="gap-2">
        <Textarea
          value={value}
          onChangeText={setValue}
          placeholder="Controlled textarea"
          rows={4}
        />
        <Text variant="muted" size="sm">
          Length: {value.length}
        </Text>
      </View>
    )
  },
}

export const Rows: Story = {
  render: () => (
    <View style={{ width: 360 }} className="gap-3">
      <View className="gap-1">
        <Text size="sm" variant="muted">
          rows={3}
        </Text>
        <Textarea rows={3} placeholder="3 rows" />
      </View>
      <View className="gap-1">
        <Text size="sm" variant="muted">
          rows={5}
        </Text>
        <Textarea rows={5} placeholder="5 rows" />
      </View>
      <View className="gap-1">
        <Text size="sm" variant="muted">
          rows={10}
        </Text>
        <Textarea rows={10} placeholder="10 rows" />
      </View>
    </View>
  ),
}

function ReaderScaledTextarea() {
  useReaderFontScaleRoot('xl')
  return (
    <View style={{ width: 360 }}>
      <Textarea className="text-reader-lg" rows={3} maxRows={10} placeholder="Reader-sized" />
    </View>
  )
}

/** forms.md → Textarea — variants: `rows` / `maxRows` count lines of the field's own size. */
export const ScaledFontKeepsLineCounts: Story = {
  render: () => <ReaderScaledTextarea />,
  play: async ({ canvasElement }) => {
    const style = getComputedStyle(canvasElement.querySelector('textarea')!)
    const line = parseFloat(style.lineHeight)
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    // reader-lg's 28px leading at the XL step: the line really is taller than text-sm's 20.
    await expect(line).toBeGreaterThan(36)
    await expect(parseFloat(style.minHeight)).toBeCloseTo(3 * line + padding, 0)
    await expect(parseFloat(style.maxHeight)).toBeCloseTo(10 * line + padding, 0)
  },
}

export const States: Story = {
  render: () => (
    <View style={{ width: 360 }} className="gap-3">
      <Textarea placeholder="Default" />
      <Textarea editable={false} value="Disabled — non-editable content" />
      <Textarea aria-invalid value="" placeholder="Error (aria-invalid)" />
    </View>
  ),
}

export const AutoGrow: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Auto-grow does not render correctly under Storybook (react-native-web-vite bundler). Verify the behavior in the Electron dev page (`pnpm desktop` → /dev/input) or on a real device. Capability ships and works on Electron + native; the Storybook environment is the outlier.',
      },
    },
  },
  render: () => {
    const [value, setValue] = useState(
      'Short start.\nType more lines and watch the textarea grow up to maxRows={6}.\n',
    )
    return (
      <View style={{ width: 360 }} className="gap-2">
        <Text variant="muted" size="sm">
          ⚠ Auto-grow is broken under Storybook&apos;s bundler. Verify on Electron (dev page) or
          native. Web: `field-sizing-content`. Native: `onContentSizeChange` clamped to envelope.
        </Text>
        <Textarea
          value={value}
          onChangeText={setValue}
          rows={2}
          maxRows={6}
          placeholder="Grows from rows=2 up to maxRows=6"
        />
      </View>
    )
  },
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="gap-2 rounded-md bg-bg-base p-4"
          style={{ width: 360 }}
        >
          <Text variant="muted" size="sm">
            {t.name}
          </Text>
          <Textarea placeholder="Default" rows={3} />
          <Textarea aria-invalid value="" placeholder="Invalid" rows={3} />
        </View>
      ))}
    </View>
  ),
}
