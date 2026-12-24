// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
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
vi.mock('@/components/ui/tabs', () => ({}))
vi.mock('@/components/ui/text', () => ({}))
vi.mock('@/components/ui/empty-state', () => ({}))
// The strip imports the registry, which loads each tab's body and badge.
vi.mock('./call-log/call-log-tab', () => ({ CallLogTab: () => null }))
vi.mock('./call-log/call-log-badge', () => ({ CallLogBadge: () => null }))
vi.mock('./logs/logs-tab', () => ({ LogsTab: () => null }))
vi.mock('./logs/logs-badge', () => ({ LogsBadge: () => null }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'tablet' }))

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
})

function entry(id: HubTabId, name: string): HubTabEntry {
  return { id, label: () => name, storyAnchored: false, Body: () => null, Badge: () => null }
}

const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent)

describe("the Select form's option descriptions", () => {
  it("are each tab's reported badge text, and none for a tab whose badge reports nothing", () => {
    render(
      createElement(HubTabStrip, { entries: [entry('calls', 'Calls'), entry('logs', 'Logs')] }),
    )
    expect(rows()).toStrictEqual(['Calls: no description', 'Logs: no description'])

    act(() => {
      diagnosticsHubStore.reportBadgeLabel('calls', '42, errors present')
    })
    expect(rows()).toStrictEqual(['Calls: 42, errors present', 'Logs: no description'])
  })
})
