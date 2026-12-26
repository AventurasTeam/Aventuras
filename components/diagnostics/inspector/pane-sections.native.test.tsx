// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import type { HttpCall, LogEntry } from '@/lib/diagnostics'

import type { PaneItem } from './pane-items'
import { PaneRow } from './pane-sections'
import type { RowActionProps } from '../row-disclosure'
import { storyDeltaView } from '../stories/delta-fixtures'

// Platform reports Android, so each content-sized label's slack is the hair space.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
// Each row stands for its Sheet's button, which is as wide as its label.
const sheetButton = vi.hoisted(
  () =>
    ({ sheetAction }: RowActionProps) =>
      sheetAction?.label,
)
vi.mock('../call-log/call-log-row', () => ({ CallLogRow: sheetButton }))
vi.mock('../logs/log-row', () => ({ LogRow: sheetButton }))
vi.mock('../delta-log/delta-log-hub-row', () => ({ DeltaLogHubRow: sheetButton }))
vi.mock('./phase-gantt', () => ({ PhaseGantt: () => null }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ ArrowUpRight: null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => children,
}))

const CALL: HttpCall = {
  id: 'call_1',
  startedAt: 0,
  method: 'GET',
  url: 'https://api.example.com/v1/models',
  requestHeaders: {},
  actionId: 'act_aaaaaa01',
  state: 'in_flight',
}
const LINE: LogEntry = {
  id: 'log_1',
  emittedAt: 0,
  level: 'warn',
  kind: 'provider.reply_cut_off',
  fields: {},
  actionId: 'act_aaaaaa01',
}

const drawn = (item: PaneItem) =>
  render(
    <PaneRow
      item={item}
      stacked
      showActionChip={false}
      expanded={false}
      onExpandedChange={() => {}}
    />,
  ).container.textContent

afterEach(cleanup)

// Android can wrap the last letter of a text sized to its content out of view.
it("gives the label of a call's Sheet button a hair of slack", () => {
  expect(drawn({ kind: 'call', key: 'call:call_1', call: CALL })).toBe('Call log\u200A')
})

it("gives the label of a log line's Sheet button a hair of slack", () => {
  expect(drawn({ kind: 'log', key: 'log:log_1', entry: LINE })).toBe('Logs\u200A')
})

it("gives the label of a delta's viewer button a hair of slack", () => {
  expect(drawn({ kind: 'delta', key: 'br_main:delta_1', view: storyDeltaView() })).toBe(
    'Delta log\u200A',
  )
})
