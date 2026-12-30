import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { EntityKindIcon } from '@/components/entity/entity-kind-icon'
import { expectFocusRing } from '@/components/ui/focus-ring-probe'
import { Text } from '@/components/ui/text'
import { themes } from '@/lib/themes'

import { CollisionListRow } from './collision-list-row'

const meta: Meta<typeof CollisionListRow> = {
  title: 'Compounds/CollisionListRow',
  component: CollisionListRow,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof CollisionListRow>

const baseRow = {
  label: 'Kael',
  description: 'A wandering swordsman.',
}

const baseCollision = {
  otherName: 'Kael',
  onJumpToOther: fn(),
  onResolve: fn(),
}

export const Default: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow row={baseRow} collision={baseCollision} />
    </View>
  ),
  play: async () => {
    // A standing state, not an event: a named group, never an assertive alert.
    expect(screen.getByRole('group', { name: 'Collision warning' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    const resolveButton = screen.getByRole('button', { name: 'Resolve →' })
    await userEvent.click(resolveButton)
    expect(baseCollision.onResolve).toHaveBeenCalledTimes(1)
  },
}

/** color.md → Non-text contrast: the stripe has no label, so it takes the mark, not the fill. */
export const StripeIsTheWarningMark: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow row={baseRow} collision={baseCollision} />
    </View>
  ),
  play: async () => {
    const strip = screen.getByRole('group', { name: 'Collision warning' })
    const stripe = strip.querySelector('.bg-warning-mark')!
    const [outer, box] = [strip.getBoundingClientRect(), stripe.getBoundingClientRect()]
    expect([box.left, box.top, box.width, box.height]).toEqual([
      outer.left,
      outer.top,
      3,
      outer.height,
    ])
    expect(getComputedStyle(strip).borderLeftWidth).toBe('0px')
  },
}

export const LongCollisionTarget: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow
        row={baseRow}
        collision={{
          ...baseCollision,
          otherName: 'Kael Vex of the Eastern Reaches',
        }}
      />
    </View>
  ),
  play: async () => {
    const box = (element: HTMLElement) => element.getBoundingClientRect()
    const strip = screen.getByRole('group', { name: 'Collision warning' })
    const resolve = screen.getByRole('button', { name: 'Resolve →' })
    await expect(box(resolve).right).toBeLessThanOrEqual(box(strip).right)
  },
}

export const WithKindIcon: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow
        row={{
          ...baseRow,
          leading: <EntityKindIcon kind="character" />,
        }}
        collision={baseCollision}
      />
    </View>
  ),
}

export const WithStatusPillSlot: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow
        row={{
          ...baseRow,
          leading: <EntityKindIcon kind="character" />,
          trailing: (
            <View className="rounded-sm bg-bg-sunken px-2 py-1">
              <Text size="xs" variant="muted">
                staged
              </Text>
            </View>
          ),
        }}
        collision={baseCollision}
      />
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
          className="rounded-md bg-bg-base p-4"
          style={{ width: 360 }}
        >
          <Text variant="muted" size="sm" className="mb-2">
            {t.name}
          </Text>
          <CollisionListRow row={baseRow} collision={baseCollision} />
        </View>
      ))}
    </View>
  ),
}

/** Resolve stays visible but inert, with its reason as the tooltip. */
export const ResolveDisabledWithReason: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <CollisionListRow
        row={baseRow}
        collision={{
          otherName: baseCollision.otherName,
          onJumpToOther: baseCollision.onJumpToOther,
          resolveDisabledReason: 'Generation is in flight. Cancel to edit.',
        }}
      />
    </View>
  ),
  play: async () => {
    expect(screen.getByTitle('Generation is in flight. Cancel to edit.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '⚠ Collides with Kael' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resolve →' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  },
}

const jumpLink = () => screen.getByRole('link', { name: '⚠ Collides with Kael' })

/** color.md → Links: the jump link rings on Tab, and Enter and a click each jump once. */
export const JumpLinkByKeyAndClick: Story = {
  args: { row: baseRow, collision: { ...baseCollision, onJumpToOther: fn() } },
  play: async ({ args }) => {
    await expectFocusRing(jumpLink())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.collision.onJumpToOther).toHaveBeenCalledTimes(1))
    await userEvent.click(jumpLink())
    await waitFor(() => expect(args.collision.onJumpToOther).toHaveBeenCalledTimes(2))
  },
}

// The strip is as tall as its Resolve button and padding, at each tier's density.
const heightStory = (viewport: string, link: number, strip: number): Story => ({
  args: { row: baseRow, collision: baseCollision },
  globals: { viewport: { value: viewport } },
  play: async () => {
    const box = (element: HTMLElement) => element.getBoundingClientRect().height
    await waitFor(() => expect(box(jumpLink())).toBe(link))
    await expect(box(screen.getByRole('group', { name: 'Collision warning' }))).toBe(strip)
  },
})

/** touch.md → Touch-target floor: the link takes 44 px, inside a strip its button already sets. */
export const PhoneStripHeight: Story = heightStory('phone390', 44, 64)

export const TabletStripHeight: Story = heightStory('tablet', 20, 64)

export const DesktopStripHeight: Story = heightStory('desktop', 20, 52)
