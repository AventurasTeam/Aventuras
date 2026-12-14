import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent } from 'storybook/test'

import { Spinner } from '@/components/ui/spinner'
import { __addTestUiLanguage, __resetUiLanguages, applyUiLanguage } from '@/lib/i18n'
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
    __addTestUiLanguage('de', { common: { tag: { remove: 'Entfernen' } } })
    applyUiLanguage('de')
    return () => {
      __resetUiLanguages()
    }
  },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen' }))
    expect(removeTag).toHaveBeenCalledTimes(1)
  },
}
