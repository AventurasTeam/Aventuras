// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useCallback, useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  hearWebUser,
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import type { AppSettingsOp } from '@/lib/actions'

import {
  AppSettingsSaveSessionProvider,
  useAppSettingsSaveSession,
  useAppSettingsSection,
  type AppSettingsSaveSessionApi,
} from './save-session'
import type { SettingsLinkParams } from './settings-links'
import type { AppSettingsFormTabId } from './tabs'
import {
  useAppSettingsTabs,
  type AppSettingsTabs,
  type SettingsLinkRequest,
} from './use-app-settings-tabs'
import { useEmbedderLanding, type EmbedderLanding } from './use-embedder-landing'

const EMBEDDER: SettingsLinkParams = { tab: 'memory', highlight: 'embedder' }

/** What the pane scrolled into view, oldest first. */
let scrolled: unknown[] = []
const PANE: SettingsPaneScroll = {
  scrollIntoView: (view) => scrolled.push(view),
  onUserAct: hearWebUser,
}

type Held = {
  tabs: AppSettingsTabs
  session: AppSettingsSaveSessionApi
  landing: EmbedderLanding
  arrive: (params: SettingsLinkParams) => void
  edit: Partial<Record<AppSettingsFormTabId, (text: string) => void>>
}

function Draft({ tab, held }: { tab: AppSettingsFormTabId; held: Partial<Held> }): ReactElement {
  const [text, setText] = useState('')
  held.edit = { ...held.edit, [tab]: setText }
  useAppSettingsSection({
    id: tab,
    tab,
    dirtyFields: text === '' ? [] : [`${tab} field`],
    getOps: () => [{ kind: 'set-lore-create-cap', value: 1 }],
    getDraftSnapshot: () => text,
    reset: () => setText(''),
  })
  return <p data-testid={`draft-${tab}`}>{text}</p>
}

function MemoryPanel({
  linkRequest,
  active,
  held,
}: {
  linkRequest: SettingsLinkRequest
  active: boolean
  held: Partial<Held>
}): ReactElement {
  const landing = useEmbedderLanding({ linkRequest, active })
  held.landing = landing
  return (
    <View>
      <Draft tab="memory" held={held} />
      <View ref={landing.headRef} testID="head" tabIndex={-1} />
    </View>
  )
}

/** The route's own session and tab hook over the Memory landing and a second form tab. */
function Surface({
  initial,
  held,
}: {
  initial: SettingsLinkParams
  held: Partial<Held>
}): ReactElement {
  const [params, setParams] = useState(initial)
  const session = useAppSettingsSaveSession()
  const clearParams = useCallback(() => setParams({}), [])
  const tabs = useAppSettingsTabs({
    params,
    clearParams,
    isPhone: false,
    isDirty: session.snapshot.dirtyFields.length > 0,
    requestLeave: session.requestLeave,
  })
  Object.assign(held, { tabs, session, arrive: setParams })
  return (
    <SettingsPaneScrollContext.Provider value={PANE}>
      <Draft tab="composer" held={held} />
      <MemoryPanel
        linkRequest={tabs.linkRequest}
        active={tabs.activeTab === 'memory'}
        held={held}
      />
      <button type="button">elsewhere</button>
    </SettingsPaneScrollContext.Provider>
  )
}

const onCommit = vi.fn<(ops: AppSettingsOp[]) => Promise<unknown>>(() => Promise.resolve())

/** Long past the first scroll and the focus after it, well inside the time growth is followed. */
const land = () => act(() => vi.advanceTimersByTime(100))
/** Past the time growth is followed. */
const settle = () => act(() => vi.advanceTimersByTime(5000))

function mount(initial: SettingsLinkParams = { tab: 'composer' }) {
  const partial: Partial<Held> = {}
  render(
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      <Surface initial={initial} held={partial} />
    </AppSettingsSaveSessionProvider>,
  )
  const held = partial as Held
  return {
    held,
    arrive: (params: SettingsLinkParams) => act(() => held.arrive(params)),
    edit: (tab: AppSettingsFormTabId) => act(() => held.edit[tab]?.('typed')),
    answer: (outcome: 'save' | 'discard' | 'cancel') =>
      act(async () => held.session.resolveLeave(outcome)),
    showTab: (tab: 'memory' | 'composer') => act(() => held.tabs.requestTab(tab)),
    grow: () => {
      act(() => held.landing.onLayoutAbove())
      land()
    },
  }
}

const head = () => screen.getByTestId('head')
const elsewhere = () => screen.getByRole('button', { name: 'elsewhere' })

beforeEach(() => {
  vi.useFakeTimers()
  scrolled = []
  onCommit.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a link for the embedder', () => {
  it('lands a cold one: the head in view, then focus on it', () => {
    mount(EMBEDDER)
    land()

    expect(scrolled).toEqual([head()])
    expect(document.activeElement).toBe(head())
  })

  it('lands one that arrives while another tab is shown', () => {
    const screenOf = mount()
    land()
    expect(scrolled).toEqual([])

    screenOf.arrive(EMBEDDER)
    land()

    expect(screenOf.held.tabs.activeTab).toBe('memory')
    expect(scrolled).toEqual([head()])
    expect(document.activeElement).toBe(head())
  })

  // A double click's second press, queued while the screen rendered.
  it('lands over a press that comes before the first frame', () => {
    mount(EMBEDDER)
    expect(scrolled).toEqual([])

    act(() => void elsewhere().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    act(() => elsewhere().focus())
    land()

    expect(scrolled).toEqual([head()])
    expect(document.activeElement).toBe(head())
  })

  it('lands again each time the same link arrives', () => {
    const screenOf = mount(EMBEDDER)
    settle()
    elsewhere().focus()

    screenOf.arrive(EMBEDDER)
    land()

    expect(scrolled).toEqual([head(), head()])
    expect(document.activeElement).toBe(head())
  })

  it.each(['save', 'discard'] as const)(
    "waits behind another tab's unsaved edit, and lands after %s",
    async (outcome) => {
      const screenOf = mount()
      screenOf.edit('composer')
      screenOf.arrive(EMBEDDER)
      land()
      expect(screenOf.held.session.pendingLeave).toBe(true)
      expect(scrolled).toEqual([])
      expect(document.activeElement).toBe(document.body)

      await screenOf.answer(outcome)
      land()

      expect(onCommit).toHaveBeenCalledTimes(outcome === 'save' ? 1 : 0)
      expect(scrolled).toEqual([head()])
      expect(document.activeElement).toBe(head())
    },
  )

  it('is dropped for good on Cancel, also once Memory is opened by hand', async () => {
    const screenOf = mount()
    screenOf.edit('composer')
    screenOf.arrive(EMBEDDER)

    await screenOf.answer('cancel')
    settle()
    expect(screenOf.held.tabs.activeTab).toBe('composer')
    act(() => screenOf.held.session.discard())
    screenOf.showTab('memory')
    settle()

    expect(screenOf.held.tabs.activeTab).toBe('memory')
    expect(scrolled).toEqual([])
    expect(document.activeElement).toBe(document.body)
  })

  it('asks nothing over unsaved edits on Memory itself, and keeps them', () => {
    const screenOf = mount({ tab: 'memory' })
    screenOf.edit('memory')

    screenOf.arrive(EMBEDDER)
    land()

    expect(screenOf.held.session.pendingLeave).toBe(false)
    expect(scrolled).toEqual([head()])
    expect(screen.getByTestId('draft-memory').textContent).toBe('typed')
    expect(screenOf.held.session.snapshot.dirtyFields).toEqual(['memory field'])
  })

  it('leaves a link for the tab itself at its top', () => {
    const screenOf = mount({ tab: 'memory' })
    settle()
    screenOf.arrive({ tab: 'memory' })
    settle()

    expect(scrolled).toEqual([])
    expect(screenOf.held.landing.asked).toBe(false)
  })

  it('leaves a link for another tab alone, also once Memory is opened by hand', () => {
    const screenOf = mount()
    screenOf.arrive({ tab: 'providers', add: '1' })
    settle()
    screenOf.showTab('memory')
    settle()

    expect(screenOf.held.tabs.activeTab).toBe('memory')
    expect(scrolled).toEqual([])
  })

  it('says the last link asked for the card until another one applies', () => {
    const screenOf = mount(EMBEDDER)
    expect(screenOf.held.landing.asked).toBe(true)

    screenOf.arrive({ tab: 'composer' })

    expect(screenOf.held.landing.asked).toBe(false)
  })

  it('ends when the tab is left before it lands, and stays ended', () => {
    const screenOf = mount()
    screenOf.arrive(EMBEDDER)
    screenOf.showTab('composer')
    settle()
    screenOf.showTab('memory')
    settle()

    expect(scrolled).toEqual([])
    expect(document.activeElement).toBe(document.body)
  })
})

describe('growth above the card', () => {
  it('is followed for a short while after the landing, and never once it has settled', () => {
    const screenOf = mount(EMBEDDER)
    land()

    screenOf.grow()
    expect(scrolled).toEqual([head(), head()])

    settle()
    screenOf.grow()
    expect(scrolled).toHaveLength(2)
  })

  it('moves no focus', () => {
    const screenOf = mount(EMBEDDER)
    land()
    elsewhere().focus()

    screenOf.grow()

    expect(scrolled).toHaveLength(2)
    expect(document.activeElement).toBe(elsewhere())
  })

  // The focus waits a timer behind the scroll; a press in between has moved on already.
  it('takes no focus from a press that came before it', () => {
    mount(EMBEDDER)
    act(() => vi.advanceTimersToNextFrame())
    expect(scrolled).toEqual([head()])
    expect(document.activeElement).toBe(document.body)

    act(() => void elsewhere().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    act(() => elsewhere().focus())
    settle()

    expect(document.activeElement).toBe(elsewhere())
  })

  it("takes focus through a held key's repeats", () => {
    mount(EMBEDDER)
    act(() => vi.advanceTimersToNextFrame())
    expect(scrolled).toEqual([head()])
    expect(document.activeElement).toBe(document.body)

    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true })
    act(() => void elsewhere().dispatchEvent(repeat))
    land()

    expect(document.activeElement).toBe(head())
  })

  it('brings no scroll ahead of the first frame, and none back once the tab is left', () => {
    const screenOf = mount()
    screenOf.arrive(EMBEDDER)

    act(() => screenOf.held.landing.onLayoutAbove())
    expect(scrolled).toEqual([])
    screenOf.showTab('composer')
    land()

    expect(scrolled).toEqual([])
  })

  it('scrolls nothing where no link landed', () => {
    const screenOf = mount({ tab: 'memory' })
    land()
    screenOf.grow()

    expect(scrolled).toEqual([])
  })

  it.each([
    ['a wheel', () => new WheelEvent('wheel', { bubbles: true })],
    ['a press', () => new MouseEvent('pointerdown', { bubbles: true })],
    ['a key', () => new KeyboardEvent('keydown', { key: 'a', bubbles: true })],
  ])('is let go at once on %s', (_name, event) => {
    const screenOf = mount(EMBEDDER)
    land()

    act(() => void elsewhere().dispatchEvent(event()))
    screenOf.grow()

    expect(scrolled).toHaveLength(1)
  })

  it('is let go between the growth and the scroll it asked for', () => {
    const screenOf = mount(EMBEDDER)
    land()

    act(() => {
      screenOf.held.landing.onLayoutAbove()
      elsewhere().dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    })
    land()

    expect(scrolled).toHaveLength(1)
  })

  // The Enter that pressed the link, still held, repeats after the landing has taken focus.
  it("is still followed through a held key's repeats", () => {
    const screenOf = mount(EMBEDDER)
    land()

    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true })
    act(() => void head().dispatchEvent(repeat))
    screenOf.grow()

    expect(scrolled).toHaveLength(2)
  })

  it('is let go when the tab is left, also once it is shown again', () => {
    const screenOf = mount(EMBEDDER)
    land()

    screenOf.showTab('composer')
    screenOf.grow()
    screenOf.showTab('memory')
    screenOf.grow()

    expect(scrolled).toHaveLength(1)
  })
})
