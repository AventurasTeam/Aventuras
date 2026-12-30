import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { __resetDiagnosticsGate, clearBuffers, configureDiagnosticsGate } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import { ContextHeader } from './context-header'
import { EditUnplaced, NoSelection, RunAgedOut } from './detail-states'
import { pushDetail } from './turns-slot'
import type { BoundariesRead } from './use-turn-boundaries'
import { T0 } from '../stories/at-time'
import { storyDelta } from '../stories/delta-fixtures'
import { box } from '../stories/row-frame'
import { button, findButton, PHONE, resetHub, WAIT } from '../stories/tab-plays'
import { recordRun, runScope, storyRun, turnScope } from '../stories/turn-fixtures'

const PER_TURN = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CLASSIFIER = 'act_b71e0488-2c11-4d3e-8f60-7a9b8c6d5e4f'
const CLOSE = 'act_c4d50e77-91aa-4b0c-b2f3-0e1d2c3b4a59'
const ENTRY = 'entry_47'

function readOf(rows: readonly TurnBoundary[], issuedAt: number): BoundariesRead {
  return { issuedAt, rows, byId: new Map(rows.map((row) => [row.entryId, row])) }
}

const READ = readOf(
  [
    {
      entryId: ENTRY,
      position: 47,
      kind: 'ai_reply',
      createPosition: 12,
      createActionId: PER_TURN,
    },
  ],
  T0 + 60_000,
)

const REPLY = storyRun({
  actionId: PER_TURN,
  kind: 'per-turn',
  startedAt: T0,
  endedAt: T0 + 2100,
  outcome: 'completed',
  anchorEntryId: ENTRY,
  targetEntryId: ENTRY,
})
const PASS = storyRun({
  actionId: CLASSIFIER,
  kind: 'periodic-classifier',
  startedAt: T0 + 3000,
  endedAt: T0 + 5000,
  outcome: 'completed',
  anchorEntryId: ENTRY,
  summary: { kind: 'periodic-classifier', fromPosition: 44, toPosition: 47 },
})
const FAILED_CLOSE = storyRun({
  actionId: CLOSE,
  kind: 'chapter-close',
  startedAt: T0 + 6000,
  endedAt: T0 + 8100,
  outcome: 'failed',
  outcomeReason: 'The metadata call failed',
  anchorEntryId: ENTRY,
  summary: { kind: 'chapter-close', chapterId: 'ch_3', sequenceNumber: 3 },
})
/** Aborted before its reply: it has no entry, so it names no target. */
const ABORTED = storyRun({
  actionId: CLOSE,
  kind: 'per-turn',
  startedAt: T0,
  endedAt: T0 + 1200,
  outcome: 'aborted',
  outcomeReason: 'user-cancel',
  anchorEntryId: undefined,
  targetEntryId: undefined,
})
const LIVE = storyRun({
  actionId: CLASSIFIER,
  kind: 'per-turn',
  startedAt: T0,
  endedAt: undefined,
  outcome: undefined,
  anchorEntryId: undefined,
  targetEntryId: undefined,
})

function Frame({ children }: { children?: ReactNode }) {
  return (
    <View className="bg-bg-base">
      <TierMark />
      {children}
    </View>
  )
}

const meta: Meta<typeof Frame> = {
  title: 'Compounds/Diagnostics/InspectorDetailStates',
  component: Frame,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    resetHub()
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof Frame>

const headers = () => screen.findAllByTestId('diagnostics-context-header', {}, WAIT)
const hub = () => diagnosticsHubStore.getHub()
// A Tag is the View around its label.
const outcomeTag = (header: HTMLElement, text: string) =>
  within(header).getByText(text).parentElement

/** A turn: its entry, its earliest run's time and how many runs it has. */
export const TurnScopeHeader: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={turnScope(REPLY, PASS, FAILED_CLOSE)} read={READ} />
      <ContextHeader scope={turnScope(REPLY)} read={null} />
      <ContextHeader scope={turnScope(REPLY)} read={readOf([], T0 + 60_000)} />
    </Frame>
  ),
  play: async () => {
    const [known, unread, removed] = await headers()
    await expect(known).toHaveTextContent(/^entry #47·23 Dec 14:02:17·3 runs$/)
    await expect(within(known!).getByText('entry #47')).toHaveClass('text-fg-primary')
    // Not read yet, and gone since: muted, since neither names an entry to go to.
    await expect(unread).toHaveTextContent(/^entry …·23 Dec 14:02:17·1 run$/)
    await expect(within(unread!).getByText('entry …')).toHaveClass('text-fg-muted')
    await expect(removed).toHaveTextContent(/^entry \(removed\)·23 Dec 14:02:17·1 run$/)
    await expect(within(removed!).getByText('entry (removed)')).toHaveClass('text-fg-muted')
    await expect(within(removed!).getByText('entry (removed)')).toHaveClass('italic')
  },
}

/** A run: kind, short id, outcome, target, start and duration. A failed close names its chapter. */
export const RunScopeHeader: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={runScope(FAILED_CLOSE)} read={READ} />
      <ContextHeader scope={runScope(PASS)} read={READ} />
      <ContextHeader scope={runScope(REPLY)} read={READ} />
    </Frame>
  ),
  play: async () => {
    const [close, pass, reply] = await headers()
    await expect(close).toHaveTextContent(
      /^chapter close·c4d50e·failed·ch\. 3·23 Dec 14:02:23·2\.10s$/,
    )
    await expect(outcomeTag(close!, 'failed')).toHaveClass('bg-danger')
    await expect(within(close!).getByText('c4d50e')).toHaveClass('font-mono')
    await expect(within(close!).getByText('23 Dec 14:02:23')).toHaveClass('font-mono')
    await expect(within(close!).getByLabelText(`Turn ${CLOSE}`)).toHaveTextContent('c4d50e')

    await expect(pass).toHaveTextContent(
      /^classifier·b71e04·completed·#44–47·23 Dec 14:02:20·2\.00s$/,
    )
    await expect(outcomeTag(pass!, 'completed')).toHaveClass('bg-success')
    await expect(reply).toHaveTextContent(
      /^per-turn·3f9a2c·completed·→ entry #47·23 Dec 14:02:17·2\.10s$/,
    )
  },
}

/** With no target to name, the field and its dot go: an aborted run, and one still running. */
export const RunScopeWithNoTarget: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={runScope(ABORTED)} read={READ} />
      <ContextHeader scope={runScope(LIVE)} read={READ} />
    </Frame>
  ),
  play: async () => {
    const [aborted, live] = await headers()
    await expect(aborted).toHaveTextContent(/^per-turn·c4d50e·aborted·23 Dec 14:02:17·1\.20s$/)
    await expect(outcomeTag(aborted!, 'aborted')).toHaveClass('bg-warning')
    await expect(live).toHaveTextContent(/^per-turn·b71e04·in flight·23 Dec 14:02:17·——$/)
    await expect(outcomeTag(live!, 'in flight')).toHaveClass('bg-bg-base')
  },
}

/** A run's target not read yet, and one gone since: muted both, and italic once it is gone. */
export const RunScopeWithATargetNotFound: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={runScope(REPLY)} read={null} />
      <ContextHeader scope={runScope(REPLY)} read={readOf([], T0 + 60_000)} />
      <ContextHeader scope={runScope(REPLY)} read={READ} />
    </Frame>
  ),
  play: async () => {
    const [unread, removed, known] = await headers()
    await expect(unread).toHaveTextContent(
      /^per-turn·3f9a2c·completed·→ entry …·23 Dec 14:02:17·2\.10s$/,
    )
    const pending = within(unread!).getByText('→ entry …')
    await expect(pending).toHaveClass('text-fg-muted')
    await expect(pending).not.toHaveClass('italic')
    await expect(removed).toHaveTextContent(
      /^per-turn·3f9a2c·completed·→ entry \(removed\)·23 Dec 14:02:17·2\.10s$/,
    )
    await expect(within(removed!).getByText('→ entry (removed)')).toHaveClass(
      'text-fg-muted',
      'italic',
    )
    await expect(within(known!).getByText('→ entry #47')).toHaveClass('text-fg-primary')
    await expect(within(known!).getByText('2.10s')).toHaveClass('font-mono')
  },
}

/** Read aloud, a target is its entry without the arrow, and a run in flight has no duration. */
export const TheHeaderReadsWell: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={runScope(REPLY)} read={READ} />
      <ContextHeader scope={runScope(LIVE)} read={READ} />
    </Frame>
  ),
  play: async () => {
    const [reply, live] = await headers()
    await expect(within(reply!).getByLabelText('entry #47')).toHaveTextContent('→ entry #47')
    await expect(within(reply!).getByText('2.10s')).not.toHaveAttribute('aria-hidden')
    await expect(within(live!).getByText('——')).toHaveAttribute('aria-hidden', 'true')
  },
}

/** Too narrow for one line, the header takes more of them and cuts nothing. */
export const HeaderWraps: Story = {
  render: () => (
    <Frame>
      <ContextHeader scope={runScope(FAILED_CLOSE)} read={READ} />
      <View style={{ width: 180 }}>
        <ContextHeader scope={runScope(FAILED_CLOSE)} read={READ} />
      </View>
    </Frame>
  ),
  play: async () => {
    const [wide, narrow] = await headers()
    await expect(box(narrow!).height).toBeGreaterThan(box(wide!).height)
    await expect(narrow!.scrollWidth).toBeLessThanOrEqual(narrow!.clientWidth)
    for (const text of ['chapter close', 'c4d50e', 'failed', 'ch. 3', '23 Dec 14:02:23', '2.10s']) {
      const field = within(narrow!).getByText(text)
      await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth)
      await expect(box(field).right).toBeLessThanOrEqual(box(narrow!).right)
    }
  },
}

/** Narrower than its widest field, the header breaks that field's text and no other. */
export const HeaderBreaksItsWidestField: Story = {
  render: () => (
    <Frame>
      <View style={{ width: 140 }}>
        <ContextHeader scope={runScope(FAILED_CLOSE)} read={READ} />
      </View>
    </Frame>
  ),
  play: async () => {
    const [header] = await headers()
    await expect(header!.scrollWidth).toBeLessThanOrEqual(header!.clientWidth)
    const date = within(header!).getByText('23 Dec 14:02:23')
    await expect(box(date).height).toBe(40)
    const inner = box(header!).right - parseFloat(getComputedStyle(header!).paddingRight)
    for (const text of ['chapter close', 'c4d50e', 'failed', 'ch. 3', '23 Dec 14:02:23', '2.10s']) {
      const field = within(header!).getByText(text)
      await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth)
      await expect(box(field).right).toBeLessThanOrEqual(inner)
      if (field !== date) await expect(box(field).height).toBeLessThanOrEqual(20)
    }
    // The dot after the broken text stays on its field's line, inside the header.
    await expect(box(date.nextElementSibling!).right).toBeLessThanOrEqual(inner)
  },
}

/** Nothing selected: canon's line alone. */
export const NothingSelected: Story = {
  render: () => (
    <Frame>
      <NoSelection agedOut={false} />
    </Frame>
  ),
  play: async () => {
    await expect(
      await screen.findByText('Select a turn or run from the list to inspect.', {}, WAIT),
    ).toBeVisible()
    await expect(screen.queryByText('Selected turn aged out.')).toBeNull()
  },
}

/** The selection was just evicted: the note stands under the line. */
export const SelectionAgedOut: Story = {
  render: () => (
    <Frame>
      <NoSelection agedOut />
    </Frame>
  ),
  play: async () => {
    const note = await screen.findByText('Selected turn aged out.', {}, WAIT)
    const line = screen.getByText('Select a turn or run from the list to inspect.')
    await expect(note).toBeVisible()
    await expect(box(note).top).toBeGreaterThanOrEqual(box(line).bottom)
  },
}

const agedOutArrival: Story['render'] = () => (
  <Frame>
    <RunAgedOut actionId={PER_TURN} />
  </Frame>
)

/** Each button opens its tab on the run and leaves no push behind. */
export const RunAgedOutOpensEachTab: Story = {
  render: agedOutArrival,
  play: async () => {
    await expect(
      await screen.findByText(
        'Turn 3f9a2c aged out — its in-memory diagnostic capture is no longer in the buffer.',
        {},
        WAIT,
      ),
    ).toBeVisible()
    await expect(
      screen.getByText(
        'Cross-cut HTTP calls, log entries, and deltas for this actionId may still exist. Open the source tab to inspect them.',
      ),
    ).toBeVisible()

    for (const [name, tab] of [
      ['Open Call log', 'calls'],
      ['Open Logs', 'logs'],
      ['Open Delta log', 'deltas'],
    ] as const) {
      diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, true))
      await userEvent.click(await findButton(name))
      await waitFor(() => expect(hub().activeTab).toBe(tab), WAIT)
      await expect(hub().slots.turns.detailPushed).toBe(false)
    }
    await expect(hub().slots.calls.actionId).toBe(PER_TURN)
    await expect(hub().slots.logs.actionId).toBe(PER_TURN)
    await expect(hub().arrival).toEqual({ tab: 'deltas', actionId: PER_TURN })
  },
}

/** Phone: the buttons reach the touch floor and wrap inside the window. */
export const RunAgedOutOnPhone: Story = {
  globals: PHONE,
  render: agedOutArrival,
  play: async () => {
    await waitForTier('phone', WAIT)
    for (const name of ['Open Call log', 'Open Logs', 'Open Delta log']) {
      await expect(box(button(name)).height).toBeGreaterThanOrEqual(44)
      await expect(box(button(name)).right).toBeLessThanOrEqual(window.innerWidth)
    }
  },
}

/** The run's branch couldn't be opened: its capture is still held, so it isn't called aged out. */
export const RunStillHeldButNotShown: Story = {
  beforeEach: () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    recordRun(REPLY)
    return () => {
      clearBuffers()
      __resetDiagnosticsGate()
    }
  },
  render: agedOutArrival,
  play: async () => {
    await expect(
      await screen.findByText(
        "Turn 3f9a2c can't be shown here: its branch couldn't be opened.",
        {},
        WAIT,
      ),
    ).toBeVisible()
    await expect(screen.queryByText(/aged out/)).toBeNull()
    await expect(button('Open Call log')).toBeVisible()
  },
}

const EDIT = storyDelta({
  id: 'delta_edit',
  branchId: 'br_fork',
  actionId: 'act_ed17c0de',
  source: 'user_edit',
})
const unplacedEdit: Story['render'] = () => (
  <Frame>
    <EditUnplaced delta={EDIT} />
  </Frame>
)

/** The button opens the Delta log on that very row and leaves no push behind. */
export const EditUnplacedOpensItsDelta: Story = {
  render: unplacedEdit,
  play: async () => {
    await expect(
      await screen.findByText("This edit's turn has no capture in the buffer", {}, WAIT),
    ).toBeVisible()
    await expect(box(button('Open Delta log')).height).toBeLessThan(44)

    diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, true))
    await userEvent.click(button('Open Delta log'))
    await waitFor(() => expect(hub().activeTab).toBe('deltas'), WAIT)
    await expect(hub().arrival).toEqual({
      tab: 'deltas',
      actionId: 'act_ed17c0de',
      focusBranchId: 'br_fork',
      focusDeltaId: 'delta_edit',
    })
    await expect(hub().slots.turns.detailPushed).toBe(false)
  },
}

/** Phone: the button reaches the touch floor. */
export const EditUnplacedOnPhone: Story = {
  globals: PHONE,
  render: unplacedEdit,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(box(await findButton('Open Delta log')).height).toBeGreaterThanOrEqual(44)
  },
}
