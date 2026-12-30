import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ComponentType } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'
import { escapeRegExp } from '@/lib/regexp'
import { diagnosticsHubStore, type HubTabId } from '@/lib/stores'

import { HubTabStrip } from './hub-tab-strip'
import { HubTabBadge } from './tab-badge'
import type { HubTabEntry } from './tabs'

// The strip reads the hub store, and every badge reports into it: each story starts and ends clean.
const meta: Meta<typeof HubTabStrip> = {
  title: 'Compounds/Diagnostics/HubTabStrip',
  component: HubTabStrip,
  parameters: { layout: 'padded' },
  beforeEach: () => {
    diagnosticsHubStore.reset()
    return () => diagnosticsHubStore.reset()
  },
}

export default meta
type Story = StoryObj<typeof HubTabStrip>

function NoBody() {
  return null
}

function NoBadge() {
  return null
}

function ProbeBadge() {
  return <HubTabBadge tab="probe" count={5} tone="neutral" />
}

function TurnsBadge() {
  return <HubTabBadge tab="turns" count={12} tone="neutral" />
}

function CallsBadge() {
  return <HubTabBadge tab="calls" count={42} tone="danger" />
}

function LogsBadge() {
  return <HubTabBadge tab="logs" count={7} tone="warning" />
}

function stubEntry(id: HubTabId, Badge: ComponentType): HubTabEntry {
  return { id, label: () => t(`diagnostics:tabs.${id}`), storyAnchored: false, Body: NoBody, Badge }
}

// Canon's five: a badge of each tone, one on the default tab, and one tab that renders none.
const ENTRIES: readonly HubTabEntry[] = [
  stubEntry('probe', ProbeBadge),
  stubEntry('turns', TurnsBadge),
  stubEntry('calls', CallsBadge),
  stubEntry('logs', LogsBadge),
  stubEntry('deltas', NoBadge),
]

// The stub badges' spoken text: the count, and the tone's meaning when it isn't neutral.
const BADGES = {
  probe: '5',
  turns: '12',
  calls: '42, errors present',
  logs: '7, warnings present',
} as const
const BADGED = ['probe', 'turns', 'calls', 'logs'] as const

const label = (id: HubTabId) => t(`diagnostics:tabs.${id}`)

/** A tab's or an option's accessible name: its label, then its badge's spoken text. */
function withBadge(id: keyof typeof BADGES): RegExp {
  return new RegExp(`^${escapeRegExp(label(id))}\\s+${escapeRegExp(BADGES[id])}$`)
}

const glyphIn = (badge: HTMLElement) => badge.querySelector('svg')

/** The shapes a glyph draws, its colour aside. */
const shapesOf = (glyph: SVGElement) =>
  Array.from(glyph.querySelectorAll('path, line, circle'), (shape) =>
    ['d', 'cx', 'x1', 'y1', 'y2'].map((name) => shape.getAttribute(name)).join(),
  )

/** A row's or trigger's own badge, its glyph there only for the tones that carry a severity. */
function badgeIn(host: HTMLElement, id: keyof typeof BADGES): HTMLElement {
  const badge = within(host).getByRole('img', { name: BADGES[id] })
  expect(glyphIn(badge) !== null).toBe(id === 'calls' || id === 'logs')
  return badge
}

/** Each badged tab's open row shows its badge, once the popover has faded in. */
async function expectRowBadges(): Promise<void> {
  const heights = new Set<number>()
  for (const id of BADGED) {
    const row = await screen.findByRole('option', { name: withBadge(id) })
    const badge = badgeIn(row, id)
    await waitFor(() => expect(badge).toBeVisible())
    heights.add(row.getBoundingClientRect().height)
  }
  expect([...heights]).toHaveLength(1)
}

const exactly = (text: string) => new RegExp(`^${escapeRegExp(text)}$`)

/** Desktop: the strip, each label with its own badge as the trigger's children. */
export const DesktopStrip: Story = {
  render: () => (
    <View>
      <TierMark />
      <HubTabStrip entries={ENTRIES} panelId="panel" />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop')
    expect(await screen.findAllByRole('tab')).toHaveLength(5)
    expect(screen.getByRole('tab', { name: label('deltas') })).toBeInTheDocument()
    for (const id of BADGED) {
      const tab = screen.getByRole('tab', { name: withBadge(id) })
      expect(badgeIn(tab, id)).toBeVisible()
    }
    // Neither a glyph nor a tab with no badge moves the labels' line, a pill standing taller than it.
    const labelTops = ENTRIES.map(
      ({ id }) => screen.getByText(label(id)).getBoundingClientRect().top,
    )
    expect(new Set(labelTops).size).toBe(1)
    const pillHeights = BADGED.map(
      (id) => screen.getByRole('img', { name: BADGES[id] }).getBoundingClientRect().height,
    )
    expect(new Set(pillHeights).size).toBe(1)
    // No tab chosen yet: the registry's default is the selected one.
    expect(screen.getByRole('tab', { name: withBadge('probe') })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // The trigger's weight and hover recolour style its label and stop at the pill.
    expect(screen.getByText(label('probe'))).toHaveClass('font-medium')
    expect(screen.getByText('5')).not.toHaveClass('font-medium')
    expect(screen.getByText(label('calls'))).toHaveClass('group-hover:text-fg-primary')
    expect(screen.getByText('42')).not.toHaveClass('group-hover:text-fg-primary')

    expect(screen.queryByRole('button', { name: t('diagnostics:tabSelect.label') })).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()

    await userEvent.click(screen.getByRole('tab', { name: withBadge('logs') }))
    await waitFor(() => expect(diagnosticsHubStore.getHub().activeTab).toBe('logs'))
    expect(screen.getByRole('tab', { name: withBadge('logs') })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('tab', { name: withBadge('probe') })).toHaveAttribute(
      'aria-selected',
      'false',
    )
  },
}

/** Tablet: five tabs overflow the strip, so they are a dropdown Select, its open rows badged. */
export const TabletSelect: Story = {
  globals: { viewport: { value: 'tablet' } },
  render: () => (
    <View>
      <TierMark />
      <HubTabStrip entries={ENTRIES} panelId="panel" />
    </View>
  ),
  play: async () => {
    await waitForTier('tablet')
    const trigger = await screen.findByRole('button', { name: t('diagnostics:tabSelect.label') })
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(trigger).toHaveClass('h-control-sm')
    // Closed, it shows the active tab's label alone.
    expect(trigger).toHaveTextContent(exactly(label('probe')))

    await userEvent.click(trigger)
    await expectRowBadges()
    expect(screen.getByRole('option', { name: label('deltas') })).toBeVisible()

    // The descriptions' source: each badge's text, and no key for a tab whose badge renders none.
    await waitFor(() =>
      expect(diagnosticsHubStore.getHub().badgeLabels).toStrictEqual({
        probe: '5',
        turns: '12',
        calls: '42, errors present',
        logs: '7, warnings present',
      }),
    )
    // With the descriptions set it is still the dropdown: an explicit mode never turns radio.
    expect(screen.getByRole('listbox')).toBeVisible()
    expect(screen.queryByRole('radiogroup', { hidden: true })).toBeNull()

    await userEvent.click(screen.getByRole('option', { name: withBadge('calls') }))
    await waitFor(() => expect(diagnosticsHubStore.getHub().activeTab).toBe('calls'))
    await waitFor(() => expect(trigger).toHaveTextContent(exactly(label('calls'))))
  },
}

/** Phone: the same dropdown, its rows with their badges. */
export const PhoneSelect: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => (
    <View>
      <TierMark />
      <HubTabStrip entries={ENTRIES} panelId="panel" />
    </View>
  ),
  play: async () => {
    await waitForTier('phone')
    const trigger = await screen.findByRole('button', { name: t('diagnostics:tabSelect.label') })
    // touch.md → Touch-target floor.
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await userEvent.click(trigger)
    expect(screen.queryByRole('tablist', { hidden: true })).toBeNull()
    await expectRowBadges()
    await userEvent.click(screen.getByRole('option', { name: label('deltas') }))
    await waitFor(() => expect(diagnosticsHubStore.getHub().activeTab).toBe('deltas'))
  },
}

/** Severity is never colour alone: a glyph shows it, the label says it. Zero still draws. */
export const BadgeLabelsPerTone: Story = {
  render: () => (
    <View className="flex-row gap-3">
      <HubTabBadge tab="turns" count={1234} tone="neutral" />
      <HubTabBadge tab="logs" count={7} tone="warning" />
      <HubTabBadge tab="calls" count={42} tone="danger" />
      <HubTabBadge tab="deltas" count={0} tone="neutral" />
    </View>
  ),
  play: async () => {
    expect(await screen.findByRole('img', { name: '1234' })).toHaveTextContent(/^1234$/)
    expect(screen.getByRole('img', { name: '7, warnings present' })).toHaveTextContent(/^7$/)
    expect(screen.getByRole('img', { name: '42, errors present' })).toHaveTextContent(/^42$/)
    expect(screen.getByText('1234').parentElement).toHaveClass('bg-bg-base', 'border-border-strong')
    expect(screen.getByText('7').parentElement).toHaveClass('bg-warning')
    expect(screen.getByText('42').parentElement).toHaveClass('bg-danger')
    expect(screen.getByRole('img', { name: '0' })).toHaveTextContent(/^0$/)
    expect(screen.getByText('0')).toBeVisible()
    expect(screen.getByText('0').parentElement).toHaveClass('bg-bg-base', 'border-border-strong')

    for (const name of ['1234', '0']) expect(glyphIn(screen.getByRole('img', { name }))).toBeNull()
    const warning = glyphIn(screen.getByRole('img', { name: '7, warnings present' }))!
    const danger = glyphIn(screen.getByRole('img', { name: '42, errors present' }))!
    expect(shapesOf(warning)).not.toEqual(shapesOf(danger))
    for (const [glyph, count] of [
      [warning, '7'],
      [danger, '42'],
    ] as const) {
      expect(glyph).toHaveAttribute('aria-hidden', 'true')
      const ink = getComputedStyle(glyph.querySelector('path, line, circle')!).stroke
      expect(ink).toBe(getComputedStyle(screen.getByText(count)).color)
    }
  },
}

function ReportingBadges() {
  const [tab, setTab] = useState<HubTabId>('calls')
  const [count, setCount] = useState(1)
  const [shown, setShown] = useState(true)
  return (
    <View className="items-start gap-3">
      <Button variant="secondary" onPress={() => setCount((n) => n + 1)}>
        <Text>{`Count ${count}`}</Text>
      </Button>
      <Button variant="secondary" onPress={() => setTab('deltas')}>
        <Text>Move to the Delta log</Text>
      </Button>
      <Button variant="secondary" onPress={() => setShown(false)}>
        <Text>Unmount</Text>
      </Button>
      {shown ? <HubTabBadge tab={tab} count={count} tone="danger" /> : null}
      <HubTabBadge tab="logs" count={0} tone="neutral" />
    </View>
  )
}

/** A badge reports its text again when it or its tab changes, and releases its own on unmount. */
export const ReportsAndReleasesItsLabel: Story = {
  render: () => <ReportingBadges />,
  play: async () => {
    const expectLabels = (labels: Partial<Record<HubTabId, string>>) =>
      waitFor(() => expect(diagnosticsHubStore.getHub().badgeLabels).toStrictEqual(labels))

    await expectLabels({ calls: '1, errors present', logs: '0' })
    await userEvent.click(screen.getByRole('button', { name: 'Count 1' }))
    await expectLabels({ calls: '2, errors present', logs: '0' })
    await userEvent.click(screen.getByRole('button', { name: 'Move to the Delta log' }))
    await expectLabels({ deltas: '2, errors present', logs: '0' })
    await userEvent.click(screen.getByRole('button', { name: 'Unmount' }))
    await expectLabels({ logs: '0' })

    // A re-render that changes neither its tab nor its text reports nothing.
    const labels = diagnosticsHubStore.getHub().badgeLabels
    await userEvent.click(screen.getByRole('button', { name: 'Count 2' }))
    await screen.findByRole('button', { name: 'Count 3' })
    expect(diagnosticsHubStore.getHub().badgeLabels).toBe(labels)
  },
}
