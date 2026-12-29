import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { JSONBlock } from '@/components/ui/json-block'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'

import { JSONViewer, type JSONViewerProps } from './json-viewer'

// JSONViewer is controlled — open state lives outside it. Stories
// pair it with a Trigger button that toggles open. The button stays
// in-frame so the docs reader sees the affordance even before
// clicking it.

// Distributes over the props union, so each story keeps its name-or-title and data-or-children pair.
type WithoutOpenState<P> = P extends unknown ? Omit<P, 'open' | 'onOpenChange'> : never
type HarnessProps = WithoutOpenState<JSONViewerProps> & { initialOpen?: boolean }

function JSONViewerHarness({ initialOpen = false, ...args }: HarnessProps) {
  const [open, setOpen] = useState(initialOpen)
  return (
    // min-h-screen: the phone Sheet sizes against the story root.
    <View className="min-h-screen items-start gap-3 p-6">
      <Button onPress={() => setOpen(true)}>
        <Text>View raw JSON</Text>
      </Button>
      <Text variant="muted" size="xs">
        {open ? 'Drawer open — press × / Esc / overlay to close.' : 'Drawer closed.'}
      </Text>
      <JSONViewer {...args} open={open} onOpenChange={setOpen} />
    </View>
  )
}

const meta: Meta<typeof JSONViewer> = {
  title: 'Compounds/JSONViewer',
  component: JSONViewer,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof JSONViewer>

const ENTITY_SHAPE = {
  id: 'ent_01HXYZ',
  kind: 'character',
  name: 'Aventuras',
  state: {
    description: 'Apprentice swordsmith haunted by an unfinished blade.',
    visual: { hair: 'Black, shoulder-length, often pinned back.' },
    traits: ['Patient', 'Anxious in crowds', 'Fluent in Old Yamato'],
  },
  awareness: { knowsAbout: ['ent_02ABC', 'ent_03DEF'] },
  classified_at: '2026-04-30T11:42:01Z',
}

const HAPPENING_SHAPE = {
  id: 'hap_03QWE',
  thread_id: 'thr_01ASD',
  summary: 'Mira tests the new blade in the courtyard.',
  involvements: [
    { entity_id: 'ent_01HXYZ', role: 'actor' },
    { entity_id: 'ent_02ABC', role: 'observer' },
  ],
  awareness_summary: { discovered: [], reinforced: ['ent_02ABC'] },
}

/**
 * Standard entity row — the canonical shape (id, kind, state,
 * awareness, timestamps merged).
 */
export const EntityShape: Story = {
  render: () => <JSONViewerHarness name="Mira (character)" data={ENTITY_SHAPE} initialOpen />,
}

/**
 * Happening shape — the spec calls out "happening row + involvements
 * + awareness summary" as the merged shape. Same drawer.
 */
export const HappeningShape: Story = {
  render: () => (
    <JSONViewerHarness name="hap_03QWE — courtyard test" data={HAPPENING_SHAPE} initialOpen />
  ),
}

/**
 * Empty object — `{}`. Drawer still renders chrome cleanly.
 */
export const EmptyObject: Story = {
  render: () => <JSONViewerHarness name="empty.json" data={{}} initialOpen />,
}

/**
 * Long row name — truncates with ellipsis at the drawer's width
 * rather than wrapping or pushing the action buttons off-row.
 */
export const LongName: Story = {
  render: () => (
    <JSONViewerHarness
      name="A character with a comically long name that exceeds the drawer width comfortably"
      data={ENTITY_SHAPE}
      initialOpen
    />
  ),
}

/**
 * Large blob — exercises the body's vertical scrolling. Header +
 * footer stay pinned; body scrolls.
 */
export const LargeBlob: Story = {
  render: () => {
    const data = {
      story_id: 'stry_01',
      seed: 'A long-running serial about a quiet swordsmith.',
      entries: Array.from({ length: 60 }, (_, i) => ({
        id: `ent_${String(i).padStart(3, '0')}`,
        ts: `2026-04-${String((i % 28) + 1).padStart(2, '0')}T08:00:00Z`,
        text: `Entry ${i + 1} — short narration line for scroll testing.`,
      })),
    }
    return <JSONViewerHarness name="story export" data={data} initialOpen />
  },
}

/**
 * Closed by default — exercises the trigger affordance and the
 * mount/unmount lifecycle (drawer not rendered while closed).
 */
export const ClosedByDefault: Story = {
  render: () => <JSONViewerHarness name="Mira (character)" data={ENTITY_SHAPE} />,
}

export const TriggerOpensDrawer: Story = {
  render: () => <JSONViewerHarness name="Mira (character)" data={ENTITY_SHAPE} />,
  play: async () => {
    const trigger = screen.getByRole('button', { name: 'View raw JSON' })
    await userEvent.click(trigger)
    // The close × is only present while the drawer is mounted.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Close raw JSON viewer' })).toBeInTheDocument(),
    )
    // Named by its visible header, as the only dialog on screen.
    expect(screen.getByRole('dialog', { name: 'Raw JSON · Mira (character)' })).toBeVisible()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  },
}

export const CloseButtonDismisses: Story = {
  render: () => <JSONViewerHarness name="Mira (character)" data={ENTITY_SHAPE} initialOpen />,
  play: async () => {
    const close = screen.getByRole('button', { name: 'Close raw JSON viewer' })
    await userEvent.click(close)
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Close raw JSON viewer' }),
      ).not.toBeInTheDocument(),
    )
  },
}

export const RendersFormattedJSON: Story = {
  render: () => <JSONViewerHarness name="snippet" data={{ alpha: 1, beta: 'two' }} initialOpen />,
}

export const CopyButtonInvokesClipboard: Story = {
  render: () => <JSONViewerHarness name="snippet" data={{ alpha: 1, beta: 'two' }} initialOpen />,
  play: async () => {
    // Stash and stub the clipboard so the test asserts behavior
    // without depending on the test runner's permissions API.
    const originalWrite = navigator.clipboard?.writeText
    const writeText = fn((_text: string) => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const copy = screen.getByRole('button', { name: /Copy/ })
    await userEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const written = writeText.mock.calls[0]?.[0] ?? ''
    expect(written).toContain('"alpha": 1')
    expect(written).toContain('"beta": "two"')

    if (originalWrite) {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: originalWrite },
        configurable: true,
      })
    }
  },
}

const CALL_TITLE = 'HTTP · POST · api.example.com · 10:42:07'

// What the props types require besides the pair under test.
const CONTROLLED = { open: false, onOpenChange: () => {} }

function scrollerAround(node: HTMLElement): HTMLElement {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el)
    if (overflowY === 'auto' || overflowY === 'scroll') return el
  }
  throw new Error('no scroll view around the node')
}

/** The header row: the element holding the heading, which a host title names the dialog without. */
function headerRow(dialog: HTMLElement): HTMLElement {
  const title = dialog.getAttribute('aria-label')
  const heading =
    title === null
      ? document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')
      : within(dialog).getByText(title).parentElement
  if (!heading?.parentElement) throw new Error('the dialog has no heading')
  return heading.parentElement
}

/** A host title replaces the whole header text: no `Raw JSON ·` prefix. */
export const TitleReplacesHeader: Story = {
  render: () => <JSONViewerHarness title={CALL_TITLE} data={{ status: 200 }} initialOpen />,
  play: async () => {
    expect(await screen.findByRole('dialog', { name: CALL_TITLE })).toBeVisible()
    expect(screen.queryByText(t('common:jsonViewer.title'))).toBeNull()

    // Held by `pnpm typecheck`: the header takes exactly one of `name` and `title`.
    // @ts-expect-error `name` and `title` are exclusive.
    const both: JSONViewerProps = { ...CONTROLLED, data: 1, name: 'a', title: 'b' }
    // @ts-expect-error one of the two is required.
    const neither: JSONViewerProps = { ...CONTROLLED, data: 1 }
    expect([both, neither]).toHaveLength(2)
  },
}

/** A host's own body, composed of blocks that each keep their own Copy. */
export const ChildrenReplaceBody: Story = {
  render: () => (
    <JSONViewerHarness title={CALL_TITLE} initialOpen>
      <JSONBlock data={{ method: 'POST', url: 'https://api.example.com/v1/messages' }} />
      <JSONBlock text={'event: message_start\ndata: {}\n'} />
    </JSONViewerHarness>
  ),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: CALL_TITLE })
    expect(within(dialog).getAllByRole('button', { name: 'Copy' })).toHaveLength(2)
    // What it holds is its host's to say, so its × names no raw JSON.
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible()
    const request = within(dialog).getByText(/"method": "POST"/)
    const stream = within(dialog).getByText('event: message_start', { exact: false })
    expect(request).toBeVisible()
    expect(stream).toBeVisible()
    const scroller = scrollerAround(request)
    expect(dialog).toContainElement(scroller)
    expect(scroller).not.toBe(dialog)
    expect(scroller).toContainElement(stream)

    // Held by `pnpm typecheck`: the body takes exactly one of `data` and `children`.
    // @ts-expect-error `data` and `children` are exclusive.
    const both: JSONViewerProps = { ...CONTROLLED, title: 'a', data: 1, children: null }
    // @ts-expect-error one of the two is required.
    const neither: JSONViewerProps = { ...CONTROLLED, title: 'a' }
    // @ts-expect-error an undefined body would leave the viewer empty.
    const empty: JSONViewerProps = { ...CONTROLLED, title: 'a', children: undefined }
    expect([both, neither, empty]).toHaveLength(3)
  },
}

/** Without the optional slots: close and Copy are the only buttons, the hint sits under the body. */
export const EditHintByDefault: Story = {
  render: () => <JSONViewerHarness name="snippet" data={{ alpha: 1 }} initialOpen />,
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Raw JSON · snippet' })
    expect(within(dialog).getAllByRole('button')).toEqual([
      within(dialog).getByRole('button', { name: t('common:jsonViewer.close') }),
      within(dialog).getByRole('button', { name: 'Copy' }),
    ])

    const hint = within(dialog).getByText(t('common:jsonViewer.editComingLater'))
    expect(hint).toBeVisible()
    const footer = scrollerAround(within(dialog).getByText(/"alpha": 1/)).nextElementSibling
    if (!footer) throw new Error('no footer under the body')
    expect(footer).toContainElement(hint)
    expect(parseFloat(getComputedStyle(footer).borderTopWidth)).toBeGreaterThan(0)
  },
}

/** A record that will never be edited drops the footer: the hint and its border. */
export const WithoutEditHint: Story = {
  render: () => (
    <JSONViewerHarness name="snippet" data={{ alpha: 1 }} editHint={false} initialOpen />
  ),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Raw JSON · snippet' })
    expect(screen.queryByText(t('common:jsonViewer.editComingLater'))).toBeNull()
    expect(scrollerAround(within(dialog).getByText(/"alpha": 1/)).nextElementSibling).toBeNull()
  },
}

const closeAutoFocus = fn((event: Event) => event.preventDefault())

/** A viewer opened from no trigger drops focus on the body, unless its host sends it back. */
export const CloseAutoFocusReachesTheHost: Story = {
  render: () => (
    <JSONViewerHarness
      name="snippet"
      data={{ alpha: 1 }}
      onCloseAutoFocus={closeAutoFocus}
      initialOpen
    />
  ),
  beforeEach: () => {
    closeAutoFocus.mockClear()
  },
  play: async () => {
    const close = await screen.findByRole('button', { name: 'Close raw JSON viewer' })
    expect(closeAutoFocus).not.toHaveBeenCalled()
    await userEvent.click(close)
    await waitFor(() => expect(closeAutoFocus).toHaveBeenCalledTimes(1), { timeout: 5000 })
    expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** The phone Sheet's body: the scroll view takes what the header and the hint leave of it. */
export const BodyFillsThePhoneSheet: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <JSONViewerHarness name="Mira (character)" data={ENTITY_SHAPE} initialOpen />,
  play: async () => {
    const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 })
    const json = within(dialog).getByText(/"id": "ent_01HXYZ"/)
    const scroller = scrollerAround(json)
    // Once the Sheet has slid in: painted, and nothing over it.
    await waitFor(
      () => {
        const { left, top, height } = scroller.getBoundingClientRect()
        expect(height).toBeGreaterThan(300)
        expect(top + height).toBeLessThanOrEqual(window.innerHeight)
        expect(json.contains(document.elementFromPoint(left + 4, top + height - 4))).toBe(true)
      },
      { timeout: 5000 },
    )
  },
}

const recordOpenChange = fn()
const headerActionPress = fn()

function HeaderActionHarness() {
  const [open, setOpen] = useState(true)
  return (
    <View className="min-h-screen items-start gap-3 p-6">
      <TierMark />
      <Button onPress={() => setOpen(true)}>
        <Text>Reopen</Text>
      </Button>
      <JSONViewer
        open={open}
        onOpenChange={(next) => {
          recordOpenChange(next)
          setOpen(next)
        }}
        title={CALL_TITLE}
        headerAction={{ label: 'Open in inspector', onPress: headerActionPress }}
        data={{ status: 200 }}
      />
    </View>
  )
}

function clearHeaderActionSpies() {
  recordOpenChange.mockClear()
  headerActionPress.mockClear()
}

/** One header action, before the close ×: a press closes the viewer, then acts, once. */
export const HeaderActionClosesThenActs: Story = {
  render: () => <HeaderActionHarness />,
  beforeEach: clearHeaderActionSpies,
  play: async () => {
    await waitForTier('desktop')
    const action = await screen.findByRole('button', { name: 'Open in inspector' })
    const close = screen.getByRole('button', { name: 'Close raw JSON viewer' })
    const header = headerRow(screen.getByRole('dialog', { name: CALL_TITLE }))
    expect(header).toContainElement(action)
    expect(header).toContainElement(close)
    expect(action.textContent).toBe('Open in inspector')
    expect(action.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await userEvent.click(action)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(headerActionPress).toHaveBeenCalledTimes(1)
    expect(recordOpenChange).toHaveBeenCalledTimes(1)
    expect(recordOpenChange).toHaveBeenNthCalledWith(1, false)
    expect(recordOpenChange.mock.invocationCallOrder[0]).toBeLessThan(
      headerActionPress.mock.invocationCallOrder[0],
    )
  },
}

/** The phone sheet has no close ×, and keeps the header action. */
export const HeaderActionOnPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <HeaderActionHarness />,
  beforeEach: clearHeaderActionSpies,
  play: async () => {
    await waitForTier('phone')
    const action = await screen.findByRole(
      'button',
      { name: 'Open in inspector' },
      { timeout: 3000 },
    )
    expect(screen.queryByRole('button', { name: 'Close raw JSON viewer' })).toBeNull()
    expect(headerRow(screen.getByRole('dialog', { name: CALL_TITLE }))).toContainElement(action)

    await userEvent.click(action)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), {
      timeout: 3000,
    })
    expect(headerActionPress).toHaveBeenCalledTimes(1)
    expect(recordOpenChange).toHaveBeenNthCalledWith(1, false)
    expect(recordOpenChange.mock.invocationCallOrder[0]).toBeLessThan(
      headerActionPress.mock.invocationCallOrder[0],
    )
  },
}

const phoneAction = () =>
  screen.findByRole('button', { name: 'Open in inspector' }, { timeout: 5000 })
const viewerGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 5000 })

/** The closing phone Sheet keeps its button, focused: only an opening's first press acts. */
export const HeaderActionRunsOncePerOpening: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <HeaderActionHarness />,
  beforeEach: clearHeaderActionSpies,
  play: async () => {
    await waitForTier('phone')
    const action = await phoneAction()
    action.focus()
    await userEvent.keyboard('{Enter}{Enter}{Enter}')
    await viewerGone()
    expect(headerActionPress).toHaveBeenCalledTimes(1)
    expect(recordOpenChange.mock.calls).toEqual([[false]])

    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    await userEvent.dblClick(await phoneAction())
    await viewerGone()
    expect(headerActionPress).toHaveBeenCalledTimes(2)
    expect(recordOpenChange.mock.calls).toEqual([[false], [false]])
  },
}

const LOG_TITLE = 'Log fields · provider.reply_cut_off · 10:42:07'
// As long as the app's longest kinds, 48 characters.
const LONG_LOG_TITLE = 'Log fields · action_layer.regenerate_follow_up_sweep_rejected · 10:42:07'

/** How many lines the text runs to, any a clamp has cut included. */
function lineCount(element: HTMLElement): number {
  const range = document.createRange()
  range.selectNodeContents(element)
  return new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size
}

async function findTitle(title: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: title }, { timeout: 5000 })
  return within(dialog).getByText(title)
}

/** The header's controls follow the title in their order, on its centre line and in the header. */
function expectControlsBeside(text: HTMLElement, controls: string[]) {
  const centreOf = ({ top, bottom }: DOMRect) => (top + bottom) / 2
  const header = headerRow(screen.getByRole('dialog'))
  let left = text.getBoundingClientRect()
  for (const name of controls) {
    const control = within(header).getByRole('button', { name }).getBoundingClientRect()
    expect(control.left).toBeGreaterThanOrEqual(left.right)
    expect(Math.abs(centreOf(control) - centreOf(text.getBoundingClientRect()))).toBeLessThan(1)
    left = control
  }
  expect(left.right).toBeLessThanOrEqual(header.getBoundingClientRect().right)
}

async function expectWholeOnTwoLines(title: string, controls: string[] = []) {
  const text = await findTitle(title)
  expect(lineCount(text)).toBe(2)
  expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight)
  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
  expectControlsBeside(text, controls)
}

/** A title too long for one line of a phone wraps, so what it ends with still shows. */
export const TitleWrapsOnPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <JSONViewerHarness title={LOG_TITLE} data={{ a: 1 }} initialOpen />,
  play: async () => {
    await expectWholeOnTwoLines(LOG_TITLE)
    // From the text, Chromium's own name has a space at each break, which no query here sees.
    await expect(screen.getByRole('dialog')).toHaveAttribute('aria-label', LOG_TITLE)
  },
}

/** A kind too long for the rest of its line breaks inside, so the time keeps the second line. */
export const LongKindBreaksInTheTitle: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <JSONViewerHarness title={LONG_LOG_TITLE} data={{ a: 1 }} initialOpen />,
  play: async () => {
    await expectWholeOnTwoLines(LONG_LOG_TITLE)
  },
}

/** The same on the narrowest phone, 320 px. */
export const LongKindOnTheNarrowestPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <JSONViewerHarness title={LONG_LOG_TITLE} data={{ a: 1 }} initialOpen />,
  play: async () => {
    await expectWholeOnTwoLines(LONG_LOG_TITLE)
  },
}

const HEADER_ACTION = { label: 'Open in inspector', onPress: () => {} }

export const TitleWrapsBesideAPhoneAction: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => (
    <JSONViewerHarness title={LOG_TITLE} headerAction={HEADER_ACTION} data={{ a: 1 }} initialOpen />
  ),
  play: async () => {
    await expectWholeOnTwoLines(LOG_TITLE, [HEADER_ACTION.label])
  },
}

/** Two lines are the most a title takes, however little the action leaves it. */
export const OverlongTitleStopsAtTwoLines: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => (
    <JSONViewerHarness
      title={LONG_LOG_TITLE}
      headerAction={HEADER_ACTION}
      data={{ a: 1 }}
      initialOpen
    />
  ),
  play: async () => {
    const text = await findTitle(LONG_LOG_TITLE)
    const lines = lineCount(text)
    expect(lines).toBeGreaterThan(2)
    expect(Math.round((text.clientHeight / text.scrollHeight) * lines)).toBe(2)
    expectControlsBeside(text, [HEADER_ACTION.label])
  },
}

export const TitleWrapsInTheDrawer: Story = {
  render: () => (
    <JSONViewerHarness title={LOG_TITLE} headerAction={HEADER_ACTION} data={{ a: 1 }} initialOpen />
  ),
  play: async () => {
    await expectWholeOnTwoLines(LOG_TITLE, [HEADER_ACTION.label, t('common:jsonViewer.close')])
  },
}

export const LongKindInTheDrawer: Story = {
  render: () => <JSONViewerHarness title={LONG_LOG_TITLE} data={{ a: 1 }} initialOpen />,
  play: async () => {
    await expectWholeOnTwoLines(LONG_LOG_TITLE, [t('common:jsonViewer.close')])
  },
}
