import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Spinner } from '@/components/ui/spinner'
import { __withTestUiLanguage } from '@/lib/i18n'
import { themes } from '@/lib/themes'

import { Tag } from './tag'
import { Text } from './text'

const meta: Meta<typeof Tag> = {
  title: 'Primitives/Tag',
  component: Tag,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof Tag>

export const Static: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Tag>tag-name</Tag>
      <Tag>another</Tag>
      <Tag>multi-word tag</Tag>
    </View>
  ),
  play: async () => {
    // NativeWind upgrades a `group` View to a Pressable, which swallows a parent row's tap.
    await expect(screen.getByText('tag-name').parentElement).not.toHaveClass('group')
  },
}

export const Removable: Story = {
  render: () => {
    const [tags, setTags] = useState(['fantasy', 'high-magic', 'ensemble'])
    return (
      <View className="flex-row flex-wrap gap-2" style={{ maxWidth: 360 }}>
        {tags.map((t) => (
          <Tag key={t} removable onRemove={() => setTags((prev) => prev.filter((x) => x !== t))}>
            {t}
          </Tag>
        ))}
        {tags.length === 0 ? (
          <Text variant="muted" size="sm">
            (all removed)
          </Text>
        ) : null}
      </View>
    )
  },
}

export const SoftTone: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Tag tone="soft">@kael</Tag>
      <Tag tone="soft">@elara</Tag>
      <Tag tone="soft" onPress={() => {}}>
        @darius
      </Tag>
    </View>
  ),
}

export const AddAffordance: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Tag>fantasy</Tag>
      <Tag>high-magic</Tag>
      <Tag dashed onPress={() => {}}>
        + tag
      </Tag>
    </View>
  ),
}

export const Disabled: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Tag disabled>disabled</Tag>
      <Tag disabled removable onRemove={() => {}}>
        disabled removable
      </Tag>
    </View>
  ),
}

export const Clickable: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Tag onPress={() => {}}>clickable label</Tag>
    </View>
  ),
  play: async () => {
    await expect(screen.getByText('clickable label').parentElement).toHaveClass('group')
  },
}

export const MixedRow: Story = {
  render: () => (
    <View className="flex-row flex-wrap gap-2" style={{ maxWidth: 480 }}>
      <Tag tone="soft">@kael</Tag>
      <Tag>fantasy</Tag>
      <Tag>high-magic</Tag>
      <Tag tone="soft">@elara</Tag>
      <Tag removable onRemove={() => {}}>
        ensemble
      </Tag>
      <Tag dashed onPress={() => {}}>
        + tag
      </Tag>
    </View>
  ),
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="rounded-md bg-bg-base p-3"
          style={{ width: 360 }}
        >
          <Text variant="muted" size="sm" className="mb-2">
            {t.name}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Tag>tag</Tag>
            <Tag tone="soft">@entity-ref</Tag>
            <Tag removable onRemove={() => {}}>
              removable
            </Tag>
            <Tag dashed onPress={() => {}}>
              + add
            </Tag>
          </View>
        </View>
      ))}
    </View>
  ),
}

export const ToneSuccess: Story = {
  render: () => <Tag tone="success">staged</Tag>,
}

export const ToneWarning: Story = {
  render: () => <Tag tone="warning">retired</Tag>,
}

export const ToneDanger: Story = {
  render: () => <Tag tone="danger">Failed</Tag>,
}

export const ToneAccent: Story = {
  render: () => <Tag tone="accent">reasoning…</Tag>,
}

/** Unfilled, unlike the other semantic tones (chips.md → Tag — tone vocabulary). */
export const ToneInfo: Story = {
  render: () => <Tag tone="info">deep</Tag>,
  play: async () => {
    const label = screen.getByText('deep')
    await expect(label).toHaveClass('text-info')
    await expect(label.parentElement).toHaveClass('border-info', 'bg-bg-base')
  },
}

export const RecentlyClassified: Story = {
  render: () => <Tag tone="recently-classified">Recently classified</Tag>,
  play: async () => {
    const label = screen.getByText('Recently classified')
    expect(label).toHaveClass('text-fg-primary')
  },
}

export const WithLeading: Story = {
  render: () => (
    <Tag tone="accent" leading={<Spinner size="sm" colorSlot="--accent-fg" />}>
      reasoning…
    </Tag>
  ),
}

export const TonesInThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="flex-row flex-wrap items-center gap-2 rounded-md bg-bg-base p-4"
          style={{ width: 360 }}
        >
          <Tag tone="default">default</Tag>
          <Tag tone="soft">soft</Tag>
          <Tag tone="info">info</Tag>
          <Tag tone="success">success</Tag>
          <Tag tone="warning">warning</Tag>
          <Tag tone="danger">danger</Tag>
          <Tag tone="accent" leading={<Spinner size="sm" colorSlot="--accent-fg" />}>
            accent
          </Tag>
          <Tag tone="recently-classified">recently-classified</Tag>
        </View>
      ))}
    </View>
  ),
}

const UNFILLED_TONES = ['default', 'soft', 'info'] as const
const FILLED_TONES = ['success', 'warning', 'danger', 'accent', 'recently-classified'] as const

/** The × of the removable tag labelled `label`, and the colour it's drawn in. */
function removeGlyph(label: string) {
  const tag = screen.getByText(label).parentElement as HTMLElement
  const button = within(tag).getByRole('button')
  const svg = button.querySelector('svg') as SVGElement
  const stroke = () => getComputedStyle(svg.querySelector('path') as SVGPathElement).stroke
  return { button, svg, stroke }
}

/**
 * An unfilled tone's × is muted and brightens on hover. A filled tone's takes the label's colour,
 * since muted vanishes into the fill, and dims on press and hover instead of changing colour.
 */
export const RemoveButtonPerTone: Story = {
  render: () => (
    <View className="flex-row flex-wrap gap-2">
      {[...UNFILLED_TONES, ...FILLED_TONES].map((tone) => (
        <Tag key={tone} tone={tone} removable onRemove={() => {}}>
          {tone}
        </Tag>
      ))}
    </View>
  ),
  play: async () => {
    for (const tone of UNFILLED_TONES) {
      const { button, svg } = removeGlyph(tone)
      await expect(svg).toHaveClass('text-fg-muted', 'group-hover/x:text-fg-primary')
      await expect(button).not.toHaveClass('active:opacity-90')
      await expect(button).not.toHaveClass('hover:opacity-90')
    }
    const drawn = Object.fromEntries(FILLED_TONES.map((tone) => [tone, removeGlyph(tone).stroke()]))
    const labels = Object.fromEntries(
      FILLED_TONES.map((tone) => [tone, getComputedStyle(screen.getByText(tone)).color]),
    )
    await expect(drawn).toEqual(labels)
    for (const tone of FILLED_TONES) {
      const { button, svg } = removeGlyph(tone)
      await expect(button).toHaveClass('active:opacity-90', 'hover:opacity-90')
      await expect(svg).not.toHaveClass('group-hover/x:text-fg-primary')
    }

    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    for (const tone of FILLED_TONES) {
      const { button, stroke } = removeGlyph(tone)
      const idle = stroke()
      await browser.userEvent.hover(button)
      await waitFor(() => expect(getComputedStyle(button).opacity).toBe('0.9'))
      await expect(stroke()).toBe(idle)
    }
    for (const tone of UNFILLED_TONES) {
      const { button, stroke } = removeGlyph(tone)
      const idle = stroke()
      await browser.userEvent.hover(button)
      await waitFor(() => expect(stroke()).not.toBe(idle))
      await expect(getComputedStyle(button).opacity).toBe('1')
    }
  },
}

/** Tabs to the × of the tag labelled `label` and returns the box-shadow it draws on focus. */
async function tabToRemove(label: string) {
  const { button, svg } = removeGlyph(label)
  await userEvent.tab()
  await waitFor(() => expect(button).toHaveFocus())
  return { button, svg, shadow: getComputedStyle(button).boxShadow }
}

/**
 * A filled tone's × takes its focus ring in the label's colour: `--focus-ring` often equals the
 * accent, so it vanishes into the fill. The 2 px ring stays inside the pill, clear of the glyph.
 */
export const RemoveFocusRingOnFilledTones: Story = {
  render: () => (
    <View className="flex-row flex-wrap gap-2">
      {FILLED_TONES.map((tone) => (
        <Tag key={tone} tone={tone} removable onRemove={() => {}}>
          {tone}
        </Tag>
      ))}
    </View>
  ),
  play: async () => {
    const rings: Record<string, string> = {}
    const expected: Record<string, string> = {}
    for (const tone of FILLED_TONES) {
      const { button, svg, shadow } = await tabToRemove(tone)
      rings[tone] = shadow.match(/(rgb\([^)]*\)) 0px 0px 0px 2px/)?.[1] ?? shadow
      expected[tone] = getComputedStyle(screen.getByText(tone)).color

      const pill = (button.parentElement as HTMLElement).getBoundingClientRect()
      const box = button.getBoundingClientRect()
      await expect(box.top - 2).toBeGreaterThanOrEqual(pill.top)
      await expect(box.bottom + 2).toBeLessThanOrEqual(pill.bottom)
      await expect(box.right + 2).toBeLessThanOrEqual(pill.right)
      const glyph = svg.getBoundingClientRect()
      await expect(glyph.left).toBeGreaterThan(box.left)
      await expect(glyph.right).toBeLessThan(box.right)
    }
    await expect(rings).toEqual(expected)
  },
}

/** An unfilled tone's × keeps the shared `--focus-ring`: default-light's #2563eb. */
export const RemoveFocusRingOnUnfilledTones: Story = {
  globals: { theme: 'default-light' },
  render: () => (
    <View className="flex-row flex-wrap gap-2">
      {UNFILLED_TONES.map((tone) => (
        <Tag key={tone} tone={tone} removable onRemove={() => {}}>
          {tone}
        </Tag>
      ))}
    </View>
  ),
  play: async () => {
    for (const tone of UNFILLED_TONES) {
      const { shadow } = await tabToRemove(tone)
      await expect(shadow).toContain('rgb(37, 99, 235) 0px 0px 0px 2px')
    }
  },
}

const removeTag = fn()

/** The remove button is named in the UI language. */
export const RemoveInAppliedLanguage: Story = {
  render: () => (
    <Tag removable onRemove={removeTag}>
      fantasy
    </Tag>
  ),
  beforeEach: () => {
    removeTag.mockClear()
    return __withTestUiLanguage('de', { common: { tag: { remove: 'Entfernen' } } })
  },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen' }))
    expect(removeTag).toHaveBeenCalledTimes(1)
  },
}
