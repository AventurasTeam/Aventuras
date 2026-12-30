import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { ExternalLink } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { IconAction } from '@/components/ui/icon-action'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  HTTP_BODIES_BYTE_CEILING_DESKTOP,
  httpCallSink,
  registerProviderSecrets,
  setHttpBodyByteCeiling,
  useDiagnosticsStore,
} from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'

import { CallLogRow } from './call-log-row'
import { STACKED_BELOW } from '../inspector/use-stacked-rows'
import type { RowActionProps } from '../row-disclosure'
import { atTime, T0 } from '../stories/at-time'
import {
  box,
  centre,
  chevronTurn,
  expectCellsClearTheChip,
  expectCentredInChip,
  expectHoverTint,
  expectOneLineAtFontScale,
  expectPhoneFrame,
  expectRowOpens,
  expectUnpainted,
  isBefore,
  OPEN_ROW_DARK,
  OPEN_ROW_LIGHT,
  scaleTexts,
  spread,
} from '../stories/row-frame'
import { stubNavigation } from '../stories/stub-navigation'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const CALL_ROW = 'diagnostics-call-row'
const CLOCK = '14:02:17'
const DAY_MS = 86_400_000
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const MODELS_URL = 'https://api.anthropic.com/v1/models?limit=1000'
const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'
const SCHEMELESS_URL = 'localhost:1234/v1/chat/completions'
const STORY_KEY = 'sk-ant-story-0123456789abcdef'
const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CHIP_LABEL = `Turn ${ACTION_ID}`
const REQUEST_BODY = JSON.stringify({
  model: 'claude-story',
  messages: [{ role: 'user', content: 'Hello' }],
})
const RESPONSE_BODY = JSON.stringify({
  id: 'msg_01',
  content: [{ type: 'text', text: 'Hi there' }],
})
const EVENT_STREAM = 'event: message_start\ndata: {"type":"message_start"}\n\n'
const ACTION_LABEL = 'Open in Call log'
const MESSAGES_TRIGGER = /api\.anthropic\.com\/v1\/messages/
const SHEET_TITLE = `HTTP · POST · api.anthropic.com · ${CLOCK}`

const IN_FLIGHT = 'In flight'
const WAITING = 'Waiting for response…'
const REQUEST_EVICTED = '(request body evicted to stay under the memory ceiling)'
const RESPONSE_EVICTED = '(response body evicted to stay under the memory ceiling)'
const NOT_CAPTURED = "(response body not captured: streamed responses aren't recorded on mobile)"

type BeginOptions = {
  method?: string
  url?: string
  /** null: the request carries no body. */
  requestBody?: string | null
  /** null: the call belongs to no run. */
  actionId?: string | null
  startedAt?: number
}

function beginCall({
  method = 'POST',
  url = MESSAGES_URL,
  requestBody = REQUEST_BODY,
  actionId = ACTION_ID,
  startedAt = T0,
}: BeginOptions = {}): string {
  return atTime(startedAt, () =>
    httpCallSink.beginCall({
      method,
      url,
      requestHeaders: { 'content-type': 'application/json', 'x-api-key': STORY_KEY },
      ...(requestBody === null ? {} : { requestBody }),
      source: 'provider:anthropic',
      ...(actionId === null ? {} : { actionId }),
    }),
  )
}

function completeCall(
  id: string,
  {
    status = 200,
    responseBody = RESPONSE_BODY,
    afterMs = 1840,
  }: { status?: number; responseBody?: string; afterMs?: number } = {},
): void {
  atTime(T0 + afterMs, () =>
    httpCallSink.completeCall(id, {
      status,
      responseHeaders: { 'content-type': 'application/json' },
      responseBody,
    }),
  )
}

function completeStreamed(id: string): void {
  atTime(T0 + 420, () =>
    httpCallSink.completeCall(id, {
      status: 200,
      responseHeaders: { 'content-type': 'text/event-stream' },
      streamed: true,
      bodyCaptured: false,
    }),
  )
}

function failCall(id: string, error: unknown): void {
  atTime(T0 + 8420, () => httpCallSink.failCall(id, error))
}

function onlyCallId(): string {
  const call = getDiagnosticsSnapshot().httpCalls[0]
  if (call === undefined) throw new Error('No call was seeded')
  return call.id
}

type HarnessProps = {
  showActionChip?: boolean
  rowAction?: RowActionProps
  onExpandedChange?: (expanded: boolean) => void
  /** A host that keeps every row open, whatever a row reports. */
  heldOpen?: boolean
  stacked?: boolean
  /** A pane narrower than the window, as a host that embeds the rows gives them. */
  paneWidth?: number
}

/** Every call in the buffer, each row with its own open state, reading the live row. */
function RowsHarness({
  showActionChip = true,
  rowAction,
  onExpandedChange,
  heldOpen = false,
  stacked,
  paneWidth,
}: HarnessProps) {
  const calls = useDiagnosticsStore((state) => state.httpCalls)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (id: string, expanded: boolean) => {
    onExpandedChange?.(expanded)
    if (heldOpen) return
    setOpen((current) => {
      const next = new Set(current)
      if (expanded) next.add(id)
      else next.delete(id)
      return next
    })
  }
  return (
    <View className="py-4" style={{ width: paneWidth }}>
      {calls.map((call) => (
        <CallLogRow
          key={call.id}
          call={call}
          expanded={heldOpen || open.has(call.id)}
          onExpandedChange={(expanded) => toggle(call.id, expanded)}
          showActionChip={showActionChip}
          stacked={stacked}
          {...rowAction}
        />
      ))}
    </View>
  )
}

const hubNavigation = stubNavigation(true)
const trailingPress = fn()
const sheetPress = fn()
const phoneExpanded = fn()
const ROW_ACTION: RowActionProps = {
  trailingAction: <IconAction icon={ExternalLink} label={ACTION_LABEL} onPress={trailingPress} />,
  sheetAction: { label: ACTION_LABEL, onPress: sheetPress },
}

const meta: Meta<typeof RowsHarness> = {
  title: 'Compounds/Diagnostics/CallLogRow',
  component: RowsHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    registerProviderSecrets({ apiKey: STORY_KEY })
    clearBuffers()
    return () => {
      clearBuffers()
      setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_DESKTOP)
      __resetHttpCallKnownSecrets()
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads()
      __resetDiagnosticsGate()
    }
  },
}

export default meta
type Story = StoryObj<typeof RowsHarness>

const callRow = () => screen.findByTestId(CALL_ROW, {}, WAIT)
const rowTrigger = (row: HTMLElement, name: RegExp = MESSAGES_TRIGGER) =>
  within(row).getByRole('button', { name })

function rowFor(path: string): HTMLElement {
  const row = screen
    .getAllByTestId(CALL_ROW)
    .find((candidate) => within(candidate).queryByText(`api.anthropic.com${path}`) !== null)
  if (row === undefined) throw new Error(`No row for ${path}`)
  return row
}

/** The row's one element named by its state: an image, so assistive tech reads the name alone. */
function stateMark(row: HTMLElement, name: string): HTMLElement {
  const mark = within(row).getByLabelText(name)
  if (mark.getAttribute('role') !== 'img') throw new Error(`"${name}" isn't an image`)
  return mark
}

// The static Chip's own View is the parent of its label.
const statusChip = (row: HTMLElement, text: string) => within(row).getByText(text).parentElement

const fades = (mark: HTMLElement) => mark.closest('.animate-fade-in') !== null

const ONE_FADE = ['start 0.2s 200', 'end 0.2s 200']

/** Fades under `row` from now on: each start with its duration, each end with the time it ran. */
function watchFades(row: HTMLElement): string[] {
  const seen: string[] = []
  const note = (what: string, { target }: Event) =>
    seen.push(`${what} ${(target as Element).textContent}`)
  row.addEventListener('animationstart', (event) => {
    if (event.animationName !== 'fade-in') return
    note(`start ${getComputedStyle(event.target as Element).animationDuration}`, event)
  })
  // Cut short, it ends in no `animationend` at all.
  row.addEventListener('animationend', (event) => {
    if (event.animationName === 'fade-in') note(`end ${event.elapsedTime.toFixed(1)}s`, event)
  })
  return seen
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 400))

/** Every block's Copy in order, each named for the block it copies. */
async function expectCopies(row: HTMLElement, blocks: [string, RegExp][]): Promise<void> {
  const copies = within(row).getAllByText(t('common:clipboard.copy'))
  await expect(copies).toHaveLength(blocks.length)
  for (const [index, [name, content]] of blocks.entries()) {
    const button = within(row).getByRole('button', { name })
    await expect(button).toContainElement(copies[index]!)
    const text = within(row).getByText(content)
    await expect(text.parentElement).toContainElement(button)
    await expect(box(button).bottom).toBeLessThanOrEqual(box(text).top)
  }
}

async function expectNote(container: HTMLElement, note: string): Promise<void> {
  const text = await within(container).findByText(note, {}, WAIT)
  await expect(text).toBeVisible()
  await expect(text).toHaveClass('italic', 'text-fg-muted')
}

/** In flight, then completed in the store: same row element, still open, filled in. */
export const InFlightRowCompletesInPlace: Story = {
  beforeEach: () => {
    beginCall()
  },
  play: async () => {
    const row = await callRow()
    const trigger = rowTrigger(row)
    // The chevron leads, turned to point at the time beside it.
    const time = within(row).getByText(CLOCK)
    await expect(isBefore(trigger.querySelector('svg')!, time)).toBe(true)
    await expect(chevronTurn(trigger)).toBe(-90)
    // The name is the row's content: the state and never the placeholder duration.
    await expect(trigger).toHaveAccessibleName(
      `${CLOCK} POST api.anthropic.com/v1/messages ${IN_FLIGHT}`,
    )
    await expect(within(row).getByText('——')).toBeVisible()
    await expect(fades(stateMark(row, IN_FLIGHT))).toBe(false)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    const height = trigger.offsetHeight
    const fadesSeen = watchFades(row)

    await userEvent.click(trigger)
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'), WAIT)
    await waitFor(() => expect(chevronTurn(trigger)).toBe(0), WAIT)
    const waiting = await within(row).findByText(WAITING, {}, WAIT)
    await expect(waiting).toBeVisible()
    await expect(isBefore(within(row).getByText('Response'), waiting)).toBe(true)

    completeCall(onlyCallId())

    const code = await waitFor(() => stateMark(row, '200'), WAIT)
    await waitFor(() => expect(fadesSeen).toEqual(ONE_FADE), WAIT)
    await waitFor(() => expect(code).toBeVisible(), WAIT)
    await expect(within(row).queryByLabelText(IN_FLIGHT)).toBeNull()
    await expect(screen.getByTestId(CALL_ROW)).toBe(row)
    await expect(rowTrigger(row)).toBe(trigger)
    // The mark changes size and the row doesn't, so nothing below it moves.
    await expect(trigger.offsetHeight).toBe(height)
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(trigger).toHaveAccessibleName(
      `${CLOCK} POST api.anthropic.com/v1/messages 200 1.84s`,
    )
    await expect(within(row).queryByText(WAITING)).toBeNull()
    await expect(within(row).getByText(/"status": 200/)).toBeVisible()

    await userEvent.click(trigger)
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), WAIT)
    await expect(within(row).queryByText(/"status": 200/)).toBeNull()
  },
}

/** Covered and shown again, as the hub under a pushed screen: a finished fade stays finished. */
export const FadeRunsOnceAcrossACover: Story = {
  beforeEach: () => {
    beginCall()
  },
  play: async () => {
    const row = await callRow()
    const fadesSeen = watchFades(row)
    completeCall(onlyCallId())
    await waitFor(() => expect(fadesSeen).toEqual(ONE_FADE), WAIT)
    await waitFor(() => expect(row.getAnimations({ subtree: true })).toEqual([]), WAIT)

    row.style.display = 'none'
    await expect(row.offsetHeight).toBe(0)
    row.style.display = ''
    await expect(row.offsetHeight).toBeGreaterThan(0)
    await settle()
    await expect(fadesSeen).toEqual(ONE_FADE)

    // The next change still fades.
    failCall(onlyCallId(), new TypeError('terminated'))
    await waitFor(
      () => expect(fadesSeen).toEqual([...ONE_FADE, 'start 0.2s ERR', 'end 0.2s ERR']),
      WAIT,
    )
  },
}

/** Each state's status mark: its label, a chip in its bucket's tone, and no fade on mount. */
export const RowStates: Story = {
  beforeEach: () => {
    const at = (path: string) => beginCall({ url: `https://api.anthropic.com${path}` })
    completeCall(at('/v1/continue'), { status: 100, responseBody: '' })
    completeCall(at('/v1/ok'))
    completeCall(at('/v1/redirect'), { status: 301, responseBody: '' })
    completeCall(at('/v1/missing'), { status: 404, responseBody: '{"error":"not_found"}' })
    completeCall(at('/v1/unavailable'), { status: 503, afterMs: 12_300 })
    completeCall(at('/v1/unknown'), { status: 999 })
    failCall(at('/v1/refused'), new TypeError('fetch failed'))
    at('/v1/pending')
  },
  play: async () => {
    await waitFor(() => expect(screen.getAllByTestId(CALL_ROW)).toHaveLength(8), WAIT)

    for (const [path, label, text, fill] of [
      ['/v1/continue', '100', '100', 'bg-bg-base'],
      ['/v1/ok', '200', '200', 'bg-success'],
      ['/v1/redirect', '301', '301', 'bg-info'],
      ['/v1/missing', '404', '404', 'bg-warning'],
      ['/v1/unavailable', '503', '503', 'bg-danger'],
      ['/v1/unknown', '999', '999', 'bg-bg-base'],
      ['/v1/refused', 'Failed', 'ERR', 'bg-danger'],
    ] as const) {
      const row = rowFor(path)
      const mark = stateMark(row, label)
      await expect(mark).toBeVisible()
      await expect(fades(mark)).toBe(false)
      await expect(mark).toHaveTextContent(text)
      await expect(statusChip(row, text)).toHaveClass(fill)
    }
    await expect(within(rowFor('/v1/unavailable')).getByText('12.3s')).toBeVisible()
    await expect(within(rowFor('/v1/refused')).getByText('8.42s')).toBeVisible()
    await expect(stateMark(rowFor('/v1/pending'), IN_FLIGHT)).toBeVisible()
  },
}

/** The request with its redacted header and parsed JSON body, then the Response section. */
export const ExpansionShowsRequestAndResponse: Story = {
  beforeEach: () => {
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    const request = await within(row).findByText(/"x-api-key": "\*\*\*"/, {}, WAIT)
    await expect(request).toBeVisible()
    await expect(within(row).getByText(/"method": "POST"/)).toBe(request)
    await expect(within(row).getByText(/"content": "Hello"/)).toBeVisible()
    // Parsed, never a quoted JSON string.
    await expect(within(row).queryByText(/\\"model\\"/)).toBeNull()
    const divider = within(row).getByText('Response')
    await expect(divider).toBeVisible()
    // Drawn as a rule either side of its label.
    for (const rule of [divider.previousElementSibling, divider.nextElementSibling]) {
      await expect((rule as HTMLElement).offsetHeight).toBe(1)
      await expect((rule as HTMLElement).offsetWidth).toBeGreaterThan(20)
    }
    const response = within(row).getByText(/"status": 200/)
    await expect(isBefore(request, divider)).toBe(true)
    await expect(isBefore(divider, response)).toBe(true)
    await expect(response).toHaveTextContent('"content-type": "application/json"')
    await expect(response).toHaveTextContent('"duration": "1.84s"')
    await expect(response).not.toHaveTextContent('durationMs')
    await expect(within(row).getByText(/"text": "Hi there"/)).toBeVisible()
    await expectCopies(row, [
      ['Copy request', /"method": "POST"/],
      ['Copy request body', /"content": "Hello"/],
      ['Copy response', /"status": 200/],
      ['Copy response body', /"text": "Hi there"/],
    ])
  },
}

async function expectBodyNamesItsDay(body: HTMLElement): Promise<void> {
  const line = await within(body).findByText(`22 Dec ${CLOCK}`, {}, WAIT)
  await waitFor(() => expect(line).toBeVisible(), WAIT)
  await expect(line).toHaveClass('text-fg-muted')
  const request = within(body).getByText(/"method": "POST"/)
  await expect(box(line).bottom).toBeLessThanOrEqual(box(request).top)
}

/** The row says the clock alone, so its body opens with the day. */
export const OpenedRowNamesItsDay: Story = {
  beforeEach: () => {
    beginCall({ startedAt: T0 - DAY_MS })
  },
  play: async () => {
    const row = await callRow()
    await expect(within(row).getByText(CLOCK)).toBeVisible()
    await userEvent.click(rowTrigger(row))
    await expectBodyNamesItsDay(row)
  },
}

/** The Sheet's body opens with the same line. */
export const PhoneSheetNamesItsDay: Story = {
  globals: { viewport: { value: 'mobile1' } },
  beforeEach: () => {
    beginCall({ startedAt: T0 - DAY_MS })
  },
  play: async () => {
    await userEvent.click(rowTrigger(await callRow()))
    await expectBodyNamesItsDay(await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT))
  },
}

/** An event-stream body isn't JSON: it shows as its text. */
export const EventStreamBodyStaysText: Story = {
  beforeEach: () => {
    completeCall(beginCall(), { responseBody: EVENT_STREAM })
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await expect(await within(row).findByText(/^event: message_start/, {}, WAIT)).toBeVisible()
    await expect(within(row).queryByText(/"event: message_start/)).toBeNull()
    await expect(within(row).getByRole('button', { name: 'Copy response body' })).toBeVisible()
  },
}

/** A streamed call on mobile: the note in place of the body, the duration time to headers. */
export const NotCapturedRow: Story = {
  beforeEach: () => {
    completeStreamed(beginCall())
  },
  play: async () => {
    const row = await callRow()
    const duration = within(row).getByLabelText('0.42s, time to headers')
    await expect(duration).toHaveTextContent('0.42s')
    await expect(duration).toHaveClass('italic', 'text-fg-muted')
    await expect(duration.closest('[title]')).toHaveAttribute('title', 'time to headers')
    await expect(rowTrigger(row)).toHaveAccessibleName(
      `${CLOCK} POST api.anthropic.com/v1/messages 200 0.42s, time to headers`,
    )

    await userEvent.click(rowTrigger(row))
    await expectNote(row, NOT_CAPTURED)
    await expect(within(row).getByText(/"duration": "0\.42s \(to headers\)"/)).toBeVisible()
  },
}

/** Failed past its headers: its duration runs to the failure, so it isn't time to headers. */
export const FailedAfterItsHeaders: Story = {
  beforeEach: () => {
    const id = beginCall()
    completeStreamed(id)
    failCall(id, new TypeError('terminated'))
  },
  play: async () => {
    const row = await callRow()
    await expect(stateMark(row, 'Failed')).toBeVisible()
    const duration = within(row).getByText('8.42s')
    await expect(duration).not.toHaveClass('italic')
    await expect(duration.closest('[title]')).toBeNull()
    await expect(within(row).queryByLabelText(/time to headers/)).toBeNull()
  },
}

/** Byte pressure stripped both bodies: each slot's note, every other field intact. */
export const EvictedRow: Story = {
  beforeEach: () => {
    completeCall(beginCall())
    setHttpBodyByteCeiling(1)
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await expectNote(row, REQUEST_EVICTED)
    await expectNote(row, RESPONSE_EVICTED)
    await expect(within(row).getByText(/"method": "POST"/)).toBeVisible()
    await expect(within(row).getByText(/"status": 200/)).toBeVisible()
    await expect(within(row).queryByText(/"content": "Hello"/)).toBeNull()
    await expect(within(row).queryByText(/"text": "Hi there"/)).toBeNull()
  },
}

/** The strip took a request body alone: a call that never held a response shows no note for one. */
export const EvictedWithNoResponseHeld: Story = {
  beforeEach: () => {
    failCall(beginCall(), new TypeError('fetch failed'))
    setHttpBodyByteCeiling(1)
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await expectNote(row, REQUEST_EVICTED)
    await expect(within(row).getByText(/"error": "fetch failed"/)).toBeVisible()
    await expect(within(row).queryByText(RESPONSE_EVICTED)).toBeNull()
  },
}

/** Both marks: the request's evicted note, the response's not-captured note. */
export const BothMarksKeepTheirOwnNotes: Story = {
  beforeEach: () => {
    completeStreamed(beginCall())
    setHttpBodyByteCeiling(1)
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await expectNote(row, REQUEST_EVICTED)
    await expectNote(row, NOT_CAPTURED)
    await expect(within(row).queryByText(RESPONSE_EVICTED)).toBeNull()
  },
}

/** A GET carries no body: the request slot shows none, and three blocks render in all. */
export const GetRequestHasNoBody: Story = {
  beforeEach: () => {
    completeCall(beginCall({ method: 'GET', url: MODELS_URL, requestBody: null }), {
      responseBody: '{"data":[]}',
    })
  },
  play: async () => {
    const row = await callRow()
    // Host and path alone, cut short at the column's edge.
    const url = within(row).getByText('api.anthropic.com/v1/models')
    await expect(getComputedStyle(url).textOverflow).toBe('ellipsis')
    await userEvent.click(rowTrigger(row, /api\.anthropic\.com\/v1\/models/))
    await expect(await within(row).findByText(/"method": "GET"/, {}, WAIT)).toBeVisible()
    await expectCopies(row, [
      ['Copy request', /"method": "GET"/],
      ['Copy response', /"status": 200/],
      ['Copy response body', /"data": \[\]/],
    ])
    await expect(within(row).queryByText(REQUEST_EVICTED)).toBeNull()
  },
}

/** A URL with no host to read shows whole: one typed without its scheme, one that won't parse. */
export const UrlWithNoHostShowsWhole: Story = {
  beforeEach: () => {
    failCall(beginCall({ url: SCHEMELESS_URL }), new TypeError('fetch failed'))
    failCall(beginCall({ url: 'https://' }), new TypeError('fetch failed'))
  },
  play: async () => {
    await expect(await screen.findByText(SCHEMELESS_URL, {}, WAIT)).toBeVisible()
    await expect(screen.getByText('https://')).toBeVisible()
  },
}

/** Failed in transport: ERR, and the Error section with the message and its kind. */
export const FailedInTransport: Story = {
  beforeEach: () => {
    failCall(beginCall(), new TypeError('fetch failed'))
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    const error = await within(row).findByText(/"error": "fetch failed"/, {}, WAIT)
    await expect(error).toBeVisible()
    await expect(isBefore(within(row).getByText('Error'), error)).toBe(true)
    await expect(within(row).getByText(/"errorName": "TypeError"/)).toBeVisible()
    await expect(within(row).queryByText(/"status":/)).toBeNull()
    await expect(within(row).queryByText('Response')).toBeNull()
  },
}

/** A refused event stream: failed with a status; its slot reads ERR, its section the status. */
export const FailedWithAStatus: Story = {
  beforeEach: () => {
    const id = beginCall()
    completeCall(id, { status: 400, responseBody: '{"error":{"type":"invalid_request_error"}}' })
    failCall(id, new TypeError('Failed to read the event stream'))
  },
  play: async () => {
    const row = await callRow()
    await expect(stateMark(row, 'Failed')).toHaveTextContent('ERR')
    await expect(within(row).queryByLabelText('400')).toBeNull()
    await userEvent.click(rowTrigger(row))
    await expect(await within(row).findByText('Error', {}, WAIT)).toBeVisible()
    await expect(within(row).getByText(/"status": 400/)).toBeVisible()
    await expect(within(row).getByText(/"errorName": "TypeError"/)).toBeVisible()
    await expect(within(row).getByText(/"invalid_request_error"/)).toBeVisible()
    await expectCopies(row, [
      ['Copy request', /"method": "POST"/],
      ['Copy request body', /"content": "Hello"/],
      ['Copy error', /"errorName": "TypeError"/],
      ['Copy response body', /"invalid_request_error"/],
    ])
  },
}

/** The chip, beside the trigger, opens the inspector for the call's run and leaves the row shut. */
export const ChipOpensTheInspector: Story = {
  beforeEach: () => {
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    await expect(chip).toHaveTextContent('3f9a2c')
    await expect(rowTrigger(row).contains(chip)).toBe(false)
    await userEvent.click(chip)
    await waitFor(() => expect(diagnosticsHubStore.getHub().activeTab).toBe('turns'), WAIT)
    await expect(diagnosticsHubStore.getHub().arrival).toMatchObject({
      tab: 'turns',
      actionId: ACTION_ID,
    })
    await expect(rowTrigger(row)).toHaveAttribute('aria-expanded', 'false')
  },
}

/** A call with no run: the dashed empty chip, nothing to press. */
export const NoActionIdShowsTheEmptyChip: Story = {
  beforeEach: () => {
    completeCall(beginCall({ actionId: null }))
  },
  play: async () => {
    const row = await callRow()
    const empty = within(row).getByLabelText('No turn')
    await expect(empty).toBeVisible()
    await expect(rowTrigger(row).contains(empty)).toBe(false)
    await expect(within(row).getAllByRole('button')).toEqual([rowTrigger(row)])
  },
}

/** No chip, and the trailing action a sibling of the trigger, never inside it. */
export const TrailingActionBesideTheTrigger: Story = {
  args: {
    showActionChip: false,
    rowAction: ROW_ACTION,
  },
  beforeEach: () => {
    trailingPress.mockClear()
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    const trigger = rowTrigger(row)
    const action = within(row).getByRole('button', { name: ACTION_LABEL })
    await expect(trigger.contains(action)).toBe(false)
    await expect(action.contains(trigger)).toBe(false)
    await expect(within(row).queryByLabelText(CHIP_LABEL)).toBeNull()
    await expect(within(row).queryByLabelText('No turn')).toBeNull()
    // No chip, no column held for one.
    const gap = action.getBoundingClientRect().left - trigger.getBoundingClientRect().right
    await expect(gap).toBeLessThan(8)
    await userEvent.click(action)
    await expect(trailingPress).toHaveBeenCalledTimes(1)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  },
}

// Far apart in width in a proportional font.
const NARROW_ID = 'act_111111aa-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const WIDE_ID = 'act_ddddddaa-5b7e-4c2d-9a8e-1f2b3c4d5e6f'

/** Three runs (none, two ids) over three status marks: a code, `ERR` and the in-flight dot. */
const seedColumns = () => {
  completeCall(beginCall({ actionId: null }))
  failCall(beginCall({ actionId: NARROW_ID }), new TypeError('fetch failed'))
  beginCall({ actionId: WIDE_ID })
}

async function expectAlignedColumns(density: string, chipInset: number): Promise<HTMLElement[]> {
  await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), WAIT)
  const rows = await screen.findAllByTestId(CALL_ROW, {}, WAIT)
  const chips = ['No turn', `Turn ${NARROW_ID}`, `Turn ${WIDE_ID}`].map((label, index) =>
    within(rows[index]!).getByLabelText(label),
  )
  const ids = [within(rows[1]!).getByText('111111'), within(rows[2]!).getByText('dddddd')]
  const marks = ['200', 'Failed', IN_FLIGHT].map((label, index) => stateMark(rows[index]!, label))
  const durations = ['1.84s', '8.42s', '——'].map((text, index) =>
    within(rows[index]!).getByText(text),
  )
  for (const edges of [
    // Every chip and the placeholder fill one column, the ids under each other.
    chips.map((chip) => box(chip).left),
    chips.map((chip) => box(chip).right),
    ids.map((id) => box(id).left),
    // The marks differ in width, so only their centres line up.
    marks.map(centre),
    durations.map((duration) => box(duration).right),
    rows.map((row) => box(row).height),
  ]) {
    await expect(spread(edges)).toBeLessThan(0.5)
  }
  for (const [index, chip] of chips.entries()) {
    await expectCentredInChip(
      within(chip).getByText(['—', '111111', 'dddddd'][index]!),
      chip,
      chipInset,
    )
  }
  await expect(spread(marks.map((mark) => box(mark).width))).toBeGreaterThan(20)
  // `ERR`, the widest mark, fits its slot: the row's gap still stands before the duration.
  await expect(box(durations[1]!).left - box(marks[1]!).right).toBeGreaterThanOrEqual(12)
  await expect(within(marks[1]!).getByText('ERR').offsetHeight).toBe(16)
  return chips
}

/** Status and duration line up down the list, whatever each row's chip measures. */
export const ColumnsAlignAcrossChips: Story = {
  globals: { density: 'compact' },
  beforeEach: seedColumns,
  play: async () => {
    await expectAlignedColumns('compact', 9)
  },
}

/** The same at the widest density, with a trailing action after the chip's column. */
export const ColumnsAlignWithATrailingAction: Story = {
  globals: { density: 'comfortable' },
  args: {
    rowAction: ROW_ACTION,
  },
  beforeEach: seedColumns,
  play: async () => {
    const chips = await expectAlignedColumns('comfortable', 13)
    const actions = screen.getAllByRole('button', { name: ACTION_LABEL })
    await expect(actions).toHaveLength(3)
    for (const [index, action] of actions.entries()) {
      const [actionBox, chipBox] = [box(action), box(chips[index]!)]
      // Beside the chip on the row's one line, in a space of its own.
      await expect(actionBox.left - chipBox.right).toBe(4)
      await expect(Math.abs(actionBox.top + actionBox.bottom - chipBox.top - chipBox.bottom)).toBe(
        0,
      )
    }
  },
}

/** An outlined code with no run, a call in flight, a time to headers, and one left closed. */
const seedOpenRows = () => {
  const at = (path: string, actionId?: null) =>
    beginCall({ url: `https://api.anthropic.com${path}`, actionId })
  completeCall(at('/v1/continue', null), { status: 100, responseBody: '' })
  at('/v1/pending')
  completeStreamed(at('/v1/streamed'))
  completeCall(at('/v1/closed', null))
}

async function expectRowsOpen(colours: typeof OPEN_ROW_LIGHT): Promise<void> {
  await waitFor(() => expect(screen.getAllByTestId(CALL_ROW)).toHaveLength(4), WAIT)
  const closedRow = rowFor('/v1/closed')
  const opens = async (path: string, muted: string[], secondary: string[], filled: string[]) => {
    const row = rowFor(path)
    const trigger = rowTrigger(row, /anthropic/)
    const find = (label: string) => () => within(row).getByText(label)
    await expectRowOpens({
      row,
      trigger,
      colours,
      text: { muted: muted.map(find), secondary: secondary.map(find) },
      filled: () => filled.map((label) => find(label)()),
      marks: () => within(row).queryAllByLabelText(IN_FLIGHT),
    })
    await expectUnpainted(closedRow, rowTrigger(closedRow, /anthropic/))
    // Closed again, so the next row's body still lands in the window.
    await userEvent.click(trigger)
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), WAIT)
    await expectUnpainted(row, trigger)
  }
  await opens('/v1/continue', [CLOCK, '100', '—'], ['POST', '1.84s'], [])
  await opens('/v1/pending', [CLOCK, '——'], ['POST'], ['3f9a2c'])
  await opens('/v1/streamed', [CLOCK, '0.42s'], ['POST'], ['200', '3f9a2c'])

  const closed = within(closedRow)
  await expect(getComputedStyle(closed.getByText(CLOCK)).color).toBe(colours.muted)
  await expect(getComputedStyle(closed.getByText('—')).color).toBe(colours.muted)
  await expect(getComputedStyle(closed.getByText('1.84s')).color).toBe(colours.secondary)
}

/** Open: a tinted header in primary text, a rule, a raised body; the row under it as it was. */
export const OpenRowInLight: Story = {
  globals: { theme: 'default-light' },
  beforeEach: seedOpenRows,
  play: async () => {
    await expectRowsOpen(OPEN_ROW_LIGHT)
  },
}

export const OpenRowInDark: Story = {
  globals: { theme: 'default-dark' },
  beforeEach: seedOpenRows,
  play: async () => {
    await expectRowsOpen(OPEN_ROW_DARK)
  },
}

/** Tablet keeps the inline expansion; no Sheet opens. */
export const TabletExpandsInline: Story = {
  globals: { viewport: { value: 'tablet' } },
  beforeEach: () => {
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await waitFor(() => expect(rowTrigger(row)).toHaveAttribute('aria-expanded', 'true'), WAIT)
    await expect(within(row).getByText('Response')).toBeVisible()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** `stacked`, as in a narrow pane: the phone's two lines on tablet, their Sheet a drawer there. */
export const StackedOnTabletOpensADrawer: Story = {
  globals: { viewport: { value: 'tablet' } },
  args: {
    stacked: true,
    paneWidth: 494,
    rowAction: ROW_ACTION,
    onExpandedChange: phoneExpanded,
  },
  beforeEach: () => {
    sheetPress.mockClear()
    phoneExpanded.mockClear()
    completeCall(beginCall())
  },
  play: async () => {
    await expect(window.innerWidth).toBe(834)
    const row = await callRow()
    const press = rowTrigger(row)
    await expect(press).not.toHaveAttribute('aria-expanded')
    await expect(press).toHaveAccessibleName(`${CLOCK} POST 200 1.84s ${MESSAGES_URL}`)
    // The host's action is in the drawer's header alone.
    await expect(within(row).queryByRole('button', { name: ACTION_LABEL })).toBeNull()
    await expect(box(row).width).toBe(494)
    await expectPhoneFrame({
      row,
      press,
      cells: [
        within(row).getByText(CLOCK),
        within(row).getByText('POST'),
        stateMark(row, '200'),
        within(row).getByText('1.84s'),
      ],
      secondLine: within(row).getByText(MESSAGES_URL),
      chip: within(row).getByRole('button', { name: CHIP_LABEL }),
      chipPresses: true,
    })

    await userEvent.click(press)
    const drawer = await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)
    await expect(await within(drawer).findByText('Response', {}, WAIT)).toBeVisible()
    // On the right edge and full height, where a phone's Sheet spans the bottom.
    await waitFor(() => expect(box(drawer).right).toBeCloseTo(834, 0), WAIT)
    await expect(box(drawer).left).toBeGreaterThan(0)
    await expect(box(drawer).top).toBe(0)
    // The row under it takes no inline body.
    await expect(within(row).queryByText('Response')).toBeNull()

    await userEvent.click(within(drawer).getByRole('button', { name: ACTION_LABEL }))
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: SHEET_TITLE })).toBeNull(),
      WAIT,
    )
    await expect(sheetPress).toHaveBeenCalledTimes(1)
    await expect(phoneExpanded).toHaveBeenLastCalledWith(false)
  },
}

export const StackedRowTintsOnHover: Story = {
  globals: { viewport: { value: 'tablet' }, theme: 'default-light' },
  args: { stacked: true, paneWidth: 494 },
  beforeEach: () => {
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    await expectHoverTint(row, rowTrigger(row), '#e2e2e2')
  },
}

/** The narrowest pane that keeps the columns leaves the URL 120 px; 20 px less doesn't. */
export const NarrowestWidePaneKeepsTheUrl: Story = {
  globals: { density: 'comfortable' },
  args: { paneWidth: STACKED_BELOW, rowAction: ROW_ACTION },
  beforeEach: () => {
    completeCall(beginCall())
  },
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'comfortable'), WAIT)
    const row = await callRow()
    const url = within(row).getByText('api.anthropic.com/v1/messages')
    await expect(box(row).width).toBe(STACKED_BELOW)
    await expect(within(row).getByRole('button', { name: ACTION_LABEL })).toBeVisible()
    await expect(within(row).getByRole('button', { name: CHIP_LABEL })).toBeVisible()
    await expect(box(url).width).toBeGreaterThanOrEqual(120)

    row.parentElement!.style.width = `${STACKED_BELOW - 20}px`
    await expect(box(row).width).toBe(STACKED_BELOW - 20)
    await expect(box(url).width).toBeLessThan(120)
  },
}

/** Phone: two lines, no chevron; a press opens the titled Sheet with the action in its header. */
export const PhoneRowOpensItsSheet: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: {
    rowAction: ROW_ACTION,
    onExpandedChange: phoneExpanded,
  },
  beforeEach: () => {
    sheetPress.mockClear()
    phoneExpanded.mockClear()
    completeCall(beginCall())
  },
  play: async () => {
    const row = await callRow()
    const trigger = rowTrigger(row)
    await expect(trigger).not.toHaveAttribute('aria-expanded')
    await expect(trigger.querySelector('svg')).toBeNull()
    await expect(trigger).toHaveAccessibleName(`${CLOCK} POST 200 1.84s ${MESSAGES_URL}`)
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    await expect(trigger.contains(chip)).toBe(false)
    // The inspector's action is in the Sheet's header alone.
    await expect(within(row).queryByRole('button', { name: ACTION_LABEL })).toBeNull()

    const url = within(row).getByText(MESSAGES_URL).getBoundingClientRect()
    const duration = within(row).getByText('1.84s').getBoundingClientRect()
    await expect(url.top).toBeGreaterThanOrEqual(duration.bottom)
    await expect(duration.right).toBeLessThanOrEqual(chip.getBoundingClientRect().left)

    await userEvent.click(trigger)
    const sheet = await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)
    await expect(await within(sheet).findByText('Response', {}, WAIT)).toBeVisible()
    // The Sheet stands in for the body, so the row under it takes no open header.
    await expect(within(row).getByText(CLOCK)).toHaveClass('text-fg-muted')
    await expect(row.outerHTML).not.toMatch(/[" ]bg-(tint-hover|bg-raised)/)
    await expect(within(sheet).getByText(/"status": 200/)).toBeVisible()
    await expect(within(sheet).queryByText(t('common:jsonViewer.editComingLater'))).toBeNull()

    await userEvent.click(within(sheet).getByRole('button', { name: ACTION_LABEL }))
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: SHEET_TITLE })).toBeNull(),
      WAIT,
    )
    await expect(sheetPress).toHaveBeenCalledTimes(1)
    await expect(phoneExpanded).toHaveBeenLastCalledWith(false)
  },
}

/** A row per run chip over the first line's widest cells: `ERR`, `<0.01s`, a six-letter method. */
const seedPhoneRows = () => {
  const id = beginCall({ method: 'DELETE', actionId: WIDE_ID })
  atTime(T0 + 5, () => httpCallSink.failCall(id, new TypeError('fetch failed')))
  completeCall(beginCall({ actionId: null }))
}

async function expectPhoneRows(density: string): Promise<void> {
  await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), WAIT)
  await expect(window.innerWidth).toBe(320)
  const [failed, noRun] = await screen.findAllByTestId(CALL_ROW, {}, WAIT)
  await expectPhoneFrame({
    row: failed!,
    press: rowTrigger(failed!),
    cells: [
      within(failed!).getByText(CLOCK),
      within(failed!).getByText('DELETE'),
      stateMark(failed!, 'Failed'),
      within(failed!).getByText('<0.01s'),
    ],
    secondLine: within(failed!).getByText(MESSAGES_URL),
    chip: within(failed!).getByRole('button', { name: `Turn ${WIDE_ID}` }),
    chipPresses: true,
  })
  const empty = within(noRun!).getByLabelText('No turn')
  await expect(empty).toHaveTextContent('—')
  await expect(getComputedStyle(empty).borderTopStyle).toBe('dashed')
  await expectPhoneFrame({
    row: noRun!,
    press: rowTrigger(noRun!),
    cells: [
      within(noRun!).getByText(CLOCK),
      within(noRun!).getByText('POST'),
      stateMark(noRun!, '200'),
      within(noRun!).getByText('1.84s'),
    ],
    secondLine: within(noRun!).getByText(MESSAGES_URL),
    chip: empty,
    chipPresses: false,
  })
}

/** Phone, 320 px: the whole row presses, the URL spans it and the first line clears the chip. */
export const PhoneRowFrame: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'compact' },
  beforeEach: seedPhoneRows,
  play: async () => {
    await expectPhoneRows('compact')
  },
}

/** The same with the widest chip and padding. */
export const PhoneRowFrameComfortable: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'comfortable' },
  beforeEach: seedPhoneRows,
  play: async () => {
    await expectPhoneRows('comfortable')
  },
}

/** `seedPhoneRows`' two rows: the one with the wide chip and cells wraps, the other needs none. */
async function expectCellsWrapUnderTheChip(): Promise<void> {
  const [failed, noRun] = await screen.findAllByTestId(CALL_ROW, {}, WAIT)
  const parts = [
    {
      row: failed!,
      method: 'DELETE',
      status: 'Failed',
      duration: '<0.01s',
      run: `Turn ${WIDE_ID}`,
      lines: 2,
    },
    { row: noRun!, method: 'POST', status: '200', duration: '1.84s', run: 'No turn', lines: 1 },
  ]
  for (const { row, method, status, duration, run, lines } of parts) {
    const find = within(row)
    const taken = await expectCellsClearTheChip(
      row,
      [
        find.getByText(CLOCK),
        find.getByText(method),
        stateMark(row, status),
        find.getByText(duration),
      ],
      find.getByLabelText(run),
      find.getByText(MESSAGES_URL),
    )
    await expect(taken).toBe(lines)
    const room = rowTrigger(row).querySelector('[aria-hidden="true"]')!
    await expect(getComputedStyle(room).opacity).toBe('0')
    await expect(rowTrigger(row)).toHaveAccessibleName(
      `${CLOCK} ${method} ${status} ${duration} ${MESSAGES_URL}`,
    )
  }
}

/** The inspector's pane at its narrowest, at the widest density: the duration takes a second line. */
export const StackedRowInTheNarrowestPane: Story = {
  globals: { viewport: { value: 'tablet' }, density: 'comfortable' },
  args: { stacked: true, paneWidth: 300 },
  beforeEach: seedPhoneRows,
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'comfortable'), WAIT)
    await expectCellsWrapUnderTheChip()
  },
}

/** A 360 px phone near Android's largest font size, where the chip grows with its row's text. */
export const LargestTextOnPhone: Story = {
  globals: { viewport: { value: 'phone390' }, density: 'regular' },
  args: { paneWidth: 360 },
  beforeEach: seedPhoneRows,
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'regular'), WAIT)
    for (const row of await screen.findAllByTestId(CALL_ROW, {}, WAIT)) scaleTexts(row, 1.8)
    await expectCellsWrapUnderTheChip()
    // Wrapped, `ERR` opens the second line: its slot grows with it, or it would run off the edge.
    const [failed] = screen.getAllByTestId(CALL_ROW)
    const edge = within(failed!).getByText(CLOCK).getBoundingClientRect().left
    const mark = stateMark(failed!, 'Failed').getBoundingClientRect()
    await expect(mark.left).toBeGreaterThanOrEqual(edge)
  },
}

const ANDROID_LARGE_TEXT = 1.3

/** The widest cells at a larger font size: none breaks a clock, a method or a duration in two. */
export const LargeTextKeepsCellsOnOneLine: Story = {
  beforeEach: seedPhoneRows,
  play: async () => {
    const [failed] = await screen.findAllByTestId(CALL_ROW, {}, WAIT)
    const cell = (text: string) => within(failed!).getByText(text)
    const chip = within(failed!).getByRole('button', { name: `Turn ${WIDE_ID}` })
    const url = cell('api.anthropic.com/v1/messages')
    await expectOneLineAtFontScale(ANDROID_LARGE_TEXT, [cell(CLOCK), cell('DELETE')], url)
    await expectOneLineAtFontScale(ANDROID_LARGE_TEXT, [cell('<0.01s')], chip)
  },
}

/** The same on a 390 px phone, where the line still ends short of the chip. */
export const LargeTextOnPhone: Story = {
  globals: { viewport: { value: 'phone390' }, density: 'regular' },
  beforeEach: seedPhoneRows,
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'regular'), WAIT)
    const [failed] = await screen.findAllByTestId(CALL_ROW, {}, WAIT)
    const cell = (text: string) => within(failed!).getByText(text)
    const chip = within(failed!).getByRole('button', { name: `Turn ${WIDE_ID}` })
    const status = stateMark(failed!, 'Failed')
    await expectOneLineAtFontScale(ANDROID_LARGE_TEXT, [cell(CLOCK), cell('DELETE')], status)
    await expectOneLineAtFontScale(ANDROID_LARGE_TEXT, [cell('<0.01s')], chip)
  },
}

/** A provider's usual endpoint, scheme included, stays on one line of a 390 px phone. */
export const PhoneUrlTakesOneLine: Story = {
  globals: { viewport: { value: 'phone390' } },
  beforeEach: () => {
    completeCall(beginCall({ url: CHAT_URL }))
  },
  play: async () => {
    const url = within(await callRow()).getByText(CHAT_URL)
    await expect(window.innerWidth).toBe(390)
    await expect(url.offsetHeight).toBe(16)
  },
}

/** A long URL wraps in full, and with no host to read the Sheet's title takes it whole. */
export const PhoneShowsTheWholeUrl: Story = {
  globals: { viewport: { value: 'mobile1' } },
  beforeEach: () => {
    failCall(beginCall({ url: `${SCHEMELESS_URL}?${'q'.repeat(80)}` }), new TypeError('failed'))
  },
  play: async () => {
    const row = await callRow()
    const url = within(row).getByText(`${SCHEMELESS_URL}?${'q'.repeat(80)}`)
    await expect(getComputedStyle(url).textOverflow).not.toBe('ellipsis')
    await expect(url.scrollWidth).toBeLessThanOrEqual(url.clientWidth)
    await userEvent.click(rowTrigger(row, /localhost/))
    await expect(
      await screen.findByRole(
        'dialog',
        { name: `HTTP · POST · ${SCHEMELESS_URL}?${'q'.repeat(80)} · ${CLOCK}` },
        WAIT,
      ),
    ).toBeVisible()
  },
}

const underHubNavigation: Story['render'] = (args) => (
  <NavigationContext.Provider value={hubNavigation.value as never}>
    <RowsHarness {...args} />
  </NavigationContext.Provider>
)

/** Portaled, the Sheet would paint over a pushed screen: blur closes it, focus leaves it shut. */
export const PhoneSheetClosesWhenTheRouteBlurs: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { onExpandedChange: phoneExpanded },
  beforeEach: () => {
    hubNavigation.emit('focus')
    phoneExpanded.mockClear()
    completeCall(beginCall())
  },
  render: underHubNavigation,
  play: async () => {
    const row = await callRow()
    await userEvent.click(rowTrigger(row))
    await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)

    hubNavigation.emit('blur')
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: SHEET_TITLE })).toBeNull(),
      WAIT,
    )
    await expect(phoneExpanded).toHaveBeenLastCalledWith(false)

    hubNavigation.emit('focus')
    await settle()
    await expect(screen.queryByRole('dialog', { name: SHEET_TITLE })).toBeNull()
  },
}

/** Expanded under a covered hub, as an arrival can be: it asks to close and never paints. */
export const PhoneSheetStaysShutWhileCovered: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { onExpandedChange: phoneExpanded, heldOpen: true },
  beforeEach: () => {
    hubNavigation.emit('blur')
    phoneExpanded.mockClear()
    completeCall(beginCall())
  },
  render: underHubNavigation,
  play: async () => {
    await callRow()
    await waitFor(() => expect(phoneExpanded).toHaveBeenCalledWith(false), WAIT)
    await settle()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}
