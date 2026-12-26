// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, assertType, describe, expect, it, vi } from 'vitest'

import { i18n, t } from '@/lib/i18n'
import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'
import { HUB_INITIAL_STATE, type HubState, type HubTabId } from '@/lib/stores'

import { CallLogBadge } from './call-log/call-log-badge'
import { CallLogTab } from './call-log/call-log-tab'
import { DeltaLogBadge } from './delta-log/delta-log-badge'
import { DeltaLogTab } from './delta-log/delta-log-tab'
import { turnsBack } from './inspector/turns-back'
import { TurnsBadge } from './inspector/turns-badge'
import { TurnsTab } from './inspector/turns-tab'
import { LogsBadge } from './logs/logs-badge'
import { LogsTab } from './logs/logs-tab'
import type { placeholderEntry } from './placeholder-tab'
import { activeTabOf, DEFAULT_HUB_TAB, HUB_TABS, pushedBackOf, type HubTabEntry } from './tabs'

// The unit project can't load RN-Web chrome (lessons-learned/unit-project-no-rn-web-chrome.md):
// stub each module an entry renders through; one replacing a placeholder mocks its body, badge and
// `back`.
vi.mock('@/components/ui/empty-state', async () => {
  const { createElement } = await import('react')
  return {
    EmptyState: ({ title }: { title: string }) =>
      createElement('div', { 'data-testid': 'empty-state' }, title),
  }
})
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

afterEach(cleanup)

function entryOf(id: HubTabId): HubTabEntry {
  const entry = HUB_TABS.find((candidate) => candidate.id === id)
  if (entry === undefined) throw new Error(`the registry has no ${id} entry`)
  return entry
}

function emptyStateTitle({ Body }: HubTabEntry): string | null | undefined {
  return render(createElement(Body)).queryByTestId('empty-state')?.textContent
}

function withCopy(key: string, value: string, check: () => void): void {
  const original = String(i18n.getResource('en', 'diagnostics', key))
  i18n.addResource('en', 'diagnostics', key, value)
  try {
    check()
  } finally {
    i18n.addResource('en', 'diagnostics', key, original)
  }
}

describe('HUB_TABS', () => {
  it("lists canon's five tabs in strip order, each once", () => {
    expect(HUB_TABS.map((entry) => entry.id)).toEqual(['probe', 'turns', 'calls', 'logs', 'deltas'])
  })

  it('anchors the probe, the inspector and the delta log to the story, and neither app-global tab', () => {
    expect(Object.fromEntries(HUB_TABS.map((entry) => [entry.id, entry.storyAnchored]))).toEqual({
      probe: true,
      turns: true,
      calls: false,
      logs: false,
      deltas: true,
    })
  })

  it("labels the tabs with canon's strip names", () => {
    expect(HUB_TABS.map((entry) => entry.label())).toEqual([
      'Memory probe',
      'Per-turn inspector',
      'Call log',
      'Logs',
      'Delta log',
    ])
  })

  // A tab without its locale entry would show the raw key as its label.
  it('labels each tab with its own diagnostics:tabs copy, resolved when called', () => {
    for (const entry of HUB_TABS) {
      expect(hasCopy(`diagnostics:tabs.${entry.id}`)).toBe(true)
      expect(entry.label()).toBe(t(`diagnostics:tabs.${entry.id}`))
      withCopy(`tabs.${entry.id}`, `relabelled ${entry.id}`, () => {
        expect(entry.label()).toBe(`relabelled ${entry.id}`)
      })
    }
  })

  it('opens on the inspector while no tab has been chosen', () => {
    expect(DEFAULT_HUB_TAB).toBe('turns')
    expect(activeTabOf(HUB_INITIAL_STATE)).toBe('turns')
  })

  it.each(['probe'] as const)(
    'renders the %s placeholder as its own empty state, with no badge',
    (id) => {
      const entry = entryOf(id)
      expect(hasCopy(`diagnostics:placeholder.${id}`)).toBe(true)
      expect(emptyStateTitle(entry)).toBe(t(`diagnostics:placeholder.${id}`))
      cleanup()
      withCopy(`placeholder.${id}`, `retitled ${id}`, () => {
        expect(emptyStateTitle(entry)).toBe(`retitled ${id}`)
      })
      cleanup()
      expect(render(createElement(entry.Badge)).container.innerHTML).toBe('')
    },
  )
})

// Pinned at typecheck: an unused @ts-expect-error fails `tsc`, so a loosened id fails the build.
describe('placeholderEntry', () => {
  it('takes only a tab with placeholder copy, so a built one can give its copy up', () => {
    type PlaceholderId = Parameters<typeof placeholderEntry>[0]
    assertType<PlaceholderId>('probe')
    // @ts-expect-error — the inspector is built.
    assertType<PlaceholderId>('turns')
    // @ts-expect-error — so is the Call log.
    assertType<PlaceholderId>('calls')
    // @ts-expect-error — and Logs.
    assertType<PlaceholderId>('logs')
    // @ts-expect-error — and the Delta log.
    assertType<PlaceholderId>('deltas')
  })
})

describe('activeTabOf', () => {
  it('reads the stored tab once one is chosen', () => {
    expect(activeTabOf({ ...HUB_INITIAL_STATE, activeTab: 'deltas' })).toBe('deltas')
  })
})

describe('pushedBackOf', () => {
  const Stub = () => null

  function stubBack(pushed: boolean) {
    return {
      isPushed: vi.fn<(state: HubState) => boolean>(() => pushed),
      stepBack: vi.fn<() => void>(),
      Subtitle: Stub,
    }
  }

  function stubEntry(id: HubTabId, back?: NonNullable<HubTabEntry['back']>): HubTabEntry {
    return { id, label: () => id, storyAnchored: false, Body: Stub, Badge: Stub, back }
  }

  it("returns the active entry's back while it reports a push, handing it the whole state", () => {
    const back = stubBack(true)
    const state: HubState = { ...HUB_INITIAL_STATE, activeTab: 'calls' }
    expect(pushedBackOf(state, [stubEntry('turns'), stubEntry('calls', back)])).toBe(back)
    expect(back.isPushed).toHaveBeenCalledWith(state)
  })

  it('is null while the active entry reports no push', () => {
    const state: HubState = { ...HUB_INITIAL_STATE, activeTab: 'calls' }
    expect(pushedBackOf(state, [stubEntry('calls', stubBack(false))])).toBeNull()
  })

  it('is null for an active entry with no back', () => {
    const state: HubState = { ...HUB_INITIAL_STATE, activeTab: 'calls' }
    expect(pushedBackOf(state, [stubEntry('calls')])).toBeNull()
  })

  it('reads the default tab while none is chosen', () => {
    const back = stubBack(true)
    expect(pushedBackOf(HUB_INITIAL_STATE, [stubEntry('turns', back)])).toBe(back)
  })

  it("never asks another tab's entry, even one that would report a push", () => {
    const other = stubBack(true)
    const state: HubState = { ...HUB_INITIAL_STATE, activeTab: 'logs' }
    expect(pushedBackOf(state, [stubEntry('calls', other), stubEntry('logs')])).toBeNull()
    expect(other.isPushed).not.toHaveBeenCalled()
  })

  it('is null when the active tab has no entry in the list', () => {
    const state: HubState = { ...HUB_INITIAL_STATE, activeTab: 'probe' }
    expect(pushedBackOf(state, [stubEntry('calls', stubBack(true))])).toBeNull()
  })
})

describe('the Per-turn inspector entry', () => {
  it('mounts the inspector and its badge, anchored to the story, with its own step back', () => {
    const turns = entryOf('turns')
    expect(turns.Body).toBe(TurnsTab)
    expect(turns.Badge).toBe(TurnsBadge)
    expect(turns.storyAnchored).toBe(true)
    expect(turns.back).toBe(turnsBack)
  })
})

describe('the Call log entry', () => {
  it('mounts the Call log tab and its badge, app-global', () => {
    const calls = entryOf('calls')
    expect(calls.Body).toBe(CallLogTab)
    expect(calls.Badge).toBe(CallLogBadge)
    expect(calls.storyAnchored).toBe(false)
  })
})

describe('the Logs entry', () => {
  it('mounts the Logs tab and its badge, app-global', () => {
    const logs = entryOf('logs')
    expect(logs.Body).toBe(LogsTab)
    expect(logs.Badge).toBe(LogsBadge)
    expect(logs.storyAnchored).toBe(false)
  })
})

describe('the Delta log entry', () => {
  it('mounts the Delta log tab and its badge, anchored to the story, with no step back', () => {
    const deltas = entryOf('deltas')
    expect(deltas.Body).toBe(DeltaLogTab)
    expect(deltas.Badge).toBe(DeltaLogBadge)
    expect(deltas.storyAnchored).toBe(true)
    expect(deltas.back).toBeUndefined()
  })
})
