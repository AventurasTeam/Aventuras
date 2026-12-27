// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement, Profiler, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SelectProps } from '@/components/ui/select'
import { diagnosticsHubStore, type HubTabId } from '@/lib/stores'

import { HubTabStrip } from './hub-tab-strip'
import type { HubTabEntry } from './tabs'

// Only native speaks a description, so no story sees it: this pins what the Select is handed.
vi.mock('@/components/ui/select', () => ({
  Select: ({ options }: SelectProps) =>
    options.map(({ value, label, description }) =>
      createElement('li', { key: value }, `${label}: ${description ?? 'no description'}`),
    ),
}))
vi.mock('@/components/ui/tabs', () => {
  const Part = ({ children }: { children: ReactNode }) => children
  return { Tabs: Part, TabsList: Part, TabsTrigger: Part }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => createElement('span', null, children),
}))
// The strip imports the registry, which loads each tab's body, badge and `back`.
vi.mock('./call-log/call-log-tab', () => ({ CallLogTab: () => null }))
vi.mock('./call-log/call-log-badge', () => ({ CallLogBadge: () => null }))
vi.mock('./delta-log/delta-log-tab', () => ({ DeltaLogTab: () => null }))
vi.mock('./delta-log/delta-log-badge', () => ({ DeltaLogBadge: () => null }))
vi.mock('./inspector/turns-tab', () => ({ TurnsTab: () => null }))
vi.mock('./inspector/turns-badge', () => ({ TurnsBadge: () => null }))
vi.mock('./inspector/turns-back', () => ({
  turnsBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))
vi.mock('./logs/logs-tab', () => ({ LogsTab: () => null }))
vi.mock('./logs/logs-badge', () => ({ LogsBadge: () => null }))
vi.mock('./probe/probe-tab', () => ({ ProbeTab: () => null }))
vi.mock('./probe/probe-badge', () => ({ ProbeBadge: () => null }))
vi.mock('./probe/probe-back', () => ({
  probeBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))
const tier = vi.hoisted(() => ({ current: 'tablet' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.current }))

afterEach(() => {
  cleanup()
  tier.current = 'tablet'
  diagnosticsHubStore.reset()
})

function entry(id: HubTabId, name: string): HubTabEntry {
  return { id, label: () => name, storyAnchored: false, Body: () => null, Badge: () => null }
}

const ENTRIES = [entry('calls', 'Calls'), entry('logs', 'Logs')]

const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent)

describe("the Select form's option descriptions", () => {
  it("are each tab's reported badge text, and none for a tab whose badge reports nothing", () => {
    render(createElement(HubTabStrip, { entries: ENTRIES, panelId: 'panel' }))
    expect(rows()).toStrictEqual(['Calls: no description', 'Logs: no description'])

    act(() => {
      diagnosticsHubStore.reportBadgeLabel('calls', '42, errors present')
    })
    expect(rows()).toStrictEqual(['Calls: 42, errors present', 'Logs: no description'])
  })
})

describe('the strip form', () => {
  // Every captured call or log line changes a badge's text, which nothing in the strip reads.
  it('is not rendered again by a badge reporting its text', () => {
    tier.current = 'desktop'
    const onRender = vi.fn()
    const strip = createElement(HubTabStrip, { entries: ENTRIES, panelId: 'panel' })
    render(createElement(Profiler, { id: 'strip', onRender }, strip))
    expect(screen.getByText('Calls')).toBeDefined()
    onRender.mockClear()

    act(() => {
      diagnosticsHubStore.reportBadgeLabel('calls', '42, errors present')
    })
    expect(onRender).not.toHaveBeenCalled()
    act(() => diagnosticsHubStore.openTab('logs'))
    expect(onRender).toHaveBeenCalled()
  })
})
