import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { CalendarClock, RefreshCw, RotateCw } from 'lucide-react-native'
import { useEffect, useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { cutOffNoticeText } from '@/components/reader/cut-off-copy'
import { Icon } from '@/components/ui/icon'
import { expectThemeSelection } from '@/components/ui/selection-probe'
import { Text } from '@/components/ui/text'
import { EARTH_GREGORIAN } from '@/lib/calendar'
import { t } from '@/lib/i18n'
import { themes } from '@/lib/themes'

import { EntryCard, type EntryCardProps } from './entry-card'
import { readerBandOf } from './entry-card-head'

const baseProps = {
  // Host-resolved in the reader; stories state it outright. The two phone-fork stories
  // override it alongside the viewport global they also set.
  tier: 'desktop' as const,
  worldTimeLabel: 'Day 12 · 14:33',
  onEdit: fn(),
  onDelete: fn(),
  onRegen: fn(),
  onBranch: fn(),
  onFlipEra: fn(),
}

const aiMeta = {
  tokens: { prompt: 1840, completion: 312, reasoning: 87 },
}

// Module scope keeps the frame referentially stable — WorldTimeEditForm's
// tuple memo keys on its identity.
const ORIGIN = { year: 2024, month: 1, day: 1, hour: 0, minute: 0, second: 0 }

// 90 s past the origin — 00:01:30, so the `second` tier seeds at 30.
const editableTimeProps = {
  worldTimeRaw: 90,
  worldTimeFrame: { calendar: EARTH_GREGORIAN, origin: ORIGIN },
}

const aiEntry = {
  kind: 'ai_reply',
  content: 'The figure raises a single gloved hand.',
  meta: aiMeta,
} satisfies Partial<EntryCardProps>

// The clickable footer is found by its aria-label, so nothing else notices if
// the label degrades to a bare string on the trigger — which would silently
// drop the muted text style, since bare strings ignore TextClassContext.
function expectLabelIsOwnTextNode() {
  const label = screen.getByText(baseProps.worldTimeLabel)
  const trigger = screen.getByRole('button', { name: 'Edit time' })
  expect(label).toBeVisible()
  expect(trigger).toContainElement(label)
  expect(label).not.toBe(trigger)
}

const meta: Meta<typeof EntryCard> = {
  title: 'Compounds/EntryCard',
  component: EntryCard,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type StoryT = StoryObj<typeof EntryCard>

const wrapDecorator = (Story: () => ReactElement) => (
  <View style={{ width: 600 }}>
    <Story />
  </View>
)
const wrap = { decorators: [wrapDecorator] } satisfies Partial<StoryT>

export const UserKind: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway, ready to strike.',
  },
}

export const AiKind: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content:
      'The figure raises a single gloved hand and the air thickens around your blade — you feel the metal hum, then go still in your grip, suddenly heavier than it should be.',
    meta: aiMeta,
    reasoning:
      'The user is being aggressive but the figure is meant to read as a warden — let me lean on supernatural restraint rather than a fight scene. Use kinesthetic detail (sword going still) to telegraph "you cannot win this without thinking".',
  },
}

export const ProseSelectsWithTheThemeTint: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry },
  play: async () => {
    expectThemeSelection(await screen.findByText(aiEntry.content))
  },
}

export const AiNoReasoning: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: 'The figure tilts its head, and the air thickens around your blade.',
    meta: { tokens: { prompt: 1290, completion: 145 } },
  },
}

export const OpeningKind: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    onDelete: undefined, // opening cannot be deleted
    kind: 'opening',
    content:
      'The road from Ironshore is empty for a hundred miles. You have ridden three days; the warden waits at the next bend.',
    meta: { tokens: { prompt: 1120, completion: 89 } },
  },
}

/** A detail and no kept text: no quote, and the detail waits behind a collapsed `Details`. */
export const SystemKind: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    content: 'Generation failed: provider returned 503.',
    detail: 'The model service is temporarily unavailable. Retry in a moment.',
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const toggle = await screen.findByRole('button', { name: t('reader:systemEntry.details') })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/temporarily unavailable/)).not.toBeInTheDocument()
    expect(screen.queryByText(t('reader:systemEntry.heldTextLabel'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('reader:systemEntry.heldTextCustody'))).not.toBeInTheDocument()
  },
}

/** Before the first chunk: no count yet, the in-flight `…` alone after a dash. */
export const StreamingPending: StoryT = {
  ...wrap,
  args: {
    kind: 'streaming',
    streamingPhase: 'reply',
    content: '',
    streamingTokens: { reply: 0, reasoning: 0 },
  },
  play: async () => {
    expect(await screen.findByText(t('reader:entryCard.streamingNotStarted'))).toBeVisible()
  },
}

export const StreamingReasoning: StoryT = {
  ...wrap,
  args: {
    kind: 'streaming',
    streamingPhase: 'reasoning',
    content: '',
    reasoning: 'Thinking about how the warden would respond to direct aggression…',
    streamingTokens: { reply: 0, reasoning: 1204 },
  },
  // The toggle is the only control this state renders, so its absence is the
  // whole "card body is blank" symptom.
  play: async () => {
    expect(await screen.findByRole('button', { name: 'Show reasoning' })).toBeInTheDocument()
    expect(
      screen.getByText(t('reader:entryCard.streamingReasoning', { reasoning: 1204 })),
    ).toBeVisible()
    // parseFloat not Number: Number('') is 0, which passes with no animation at
    // all. This pins that the pulse animates, NOT the deps array — the freeze an
    // empty deps array causes is environment-dependent and does not reproduce
    // under the browser test project, where the mutation survives.
    const pulsing = screen.getByTestId('reasoning-pulse')
    await waitFor(() => expect(parseFloat(pulsing.style.opacity)).toBeLessThan(0.9))
  },
}

export const StreamingReply: StoryT = {
  ...wrap,
  args: {
    kind: 'streaming',
    streamingPhase: 'reply',
    reasoning: 'Thought about how the warden would respond to direct aggression.',
    content: 'The figure raises a single gloved hand and the air thickens around your bla',
    streamingTokens: { reply: 17, reasoning: 1204 },
  },
  play: async () => {
    expect(
      await screen.findByText(
        t('reader:entryCard.streamingReplyWithReasoning', { reply: 17, reasoning: 1204 }),
      ),
    ).toBeVisible()
  },
}

/** A provider that streams no reasoning: the reply's count alone, `M…`. */
export const StreamingReplyNoReasoning: StoryT = {
  ...wrap,
  args: {
    kind: 'streaming',
    streamingPhase: 'reply',
    content: 'The figure raises a single gloved hand',
    streamingTokens: { reply: 8, reasoning: 0 },
  },
  play: async () => {
    expect(
      await screen.findByText(t('reader:entryCard.streamingReply', { reply: 8 })),
    ).toBeVisible()
  },
}

export const EditMode: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
  },
}

/** Marked as handled, so a Sheet open over the card doesn't close on the same press. */
export const EscapeCancelsTheEditAlone: StoryT = {
  ...wrap,
  args: { ...EditMode.args, onCancelEdit: fn() } as EntryCardProps,
  play: async ({ args }) => {
    const field = screen.getByRole('textbox')
    const unhandled = fireEvent.keyDown(field, { key: 'Escape' })
    expect(args.onCancelEdit).toHaveBeenCalledTimes(1)
    expect(unhandled).toBe(false)
  },
}

/** An Escape that ends an IME composition drops the composition, not the edit. */
export const EscapeEndingACompositionKeepsTheEdit: StoryT = {
  ...wrap,
  args: { ...EditMode.args, onCancelEdit: fn() } as EntryCardProps,
  play: async ({ args }) => {
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape', isComposing: true })
    expect(args.onCancelEdit).not.toHaveBeenCalled()
  },
}

/** The head turn's action: the reply below it answers text that is being rewritten. */
export const EditModeWithRegen: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
}

/** Untouched draft: neither commit button has anything to save, and a regenerate that
    saved nothing belongs to the reply's own control behind its cascade confirm. */
export const EditModePristine: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    editDirty: false,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    await expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Save & regenerate/ })).toBeDisabled()
    // Backing out of an untouched draft has to stay reachable.
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toBeDisabled()
  },
}

/** Frozen scene on an earlier `user_action`: rollback is named, branching is not. */
export const EditModeNoticeFrozenNoBranch: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    contentEditNotice: 'scene-frozen',
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    await expect(screen.getByText(/Rolling back is the only remedy/)).toBeVisible()
    expect(screen.queryByText(/Branch from here/)).not.toBeInTheDocument()
  },
}

/** The same frozen scene on a reply, whose action cluster does carry a branch. */
export const EditModeNoticeFrozen: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    editing: true,
    contentEditNotice: 'scene-frozen',
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    await expect(screen.getByText(/Branch from here, or roll back/)).toBeVisible()
  },
}

/** Scene still reachable from this row: a nudge, with no structural remedy named. */
export const EditModeNoticeSceneHere: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    editing: true,
    contentEditNotice: 'scene-here',
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    await expect(screen.getByText(/Update them separately/)).toBeVisible()
    expect(screen.queryByText(/roll back/)).not.toBeInTheDocument()
  },
}

/** The control the frozen notice names, on the row that actually carries it: the
    editor hides the action cluster, so no notice story can prove it exists. */
export const BranchActionOnAiReply: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
  },
  play: async () => {
    await expect(screen.getByRole('button', { name: 'Branch from here' })).toBeVisible()
  },
}

const FIX_PROFILE = t('reader:systemEntry.fixProfile')
const NOTICE_MAX_OUTPUT = cutOffNoticeText({ cause: 'max-output', outputTokens: 4096, limit: 4096 })
const NOTICE_WINDOW = cutOffNoticeText({ cause: 'window', outputTokens: 1200, limit: 65536 })
const NOTICE_UNKNOWN = cutOffNoticeText({ cause: 'unknown', outputTokens: 2048 })
const NOTICE_INTERRUPTED = cutOffNoticeText({ cause: 'interrupted' })
const NOTICE_CONTENT_FILTER = cutOffNoticeText({ cause: 'content-filter' })

// entry-card.md → Cut-off notice.
function expectNoticeBetweenProseAndFooter(text: string) {
  const notice = screen.getByText(text)
  const prose = screen.getByText(aiEntry.content)
  const footer = screen.getByText(baseProps.worldTimeLabel)
  expect(prose.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(
    0,
  )
  expect(notice.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(
    0,
  )
}

/** Max-output cut: the notice offers `Fix profile` and has no dismiss. */
export const CutOffNoticeMaxOutput: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    cutOffNotice: { text: NOTICE_MAX_OUTPUT, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async ({ args }) => {
    await expect(screen.getByText(NOTICE_MAX_OUTPUT)).toBeVisible()
    expectNoticeBetweenProseAndFooter(NOTICE_MAX_OUTPUT)
    expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
    // The phone tap floor stays off desktop, where the grown box would reach the block above.
    const link = screen.getByRole('link', { name: 'Fix profile' })
    expect(link.getBoundingClientRect().height).toBeLessThan(44)
    await userEvent.click(link)
    await waitFor(() => expect(args.cutOffNotice?.action?.onPress).toHaveBeenCalledTimes(1))
  },
}

/** color.md → Links: the notice's fix is a link; Enter follows it. */
export const CutOffNoticeActionByKey: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    cutOffNotice: { text: NOTICE_MAX_OUTPUT, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async ({ args }) => {
    const label = getComputedStyle(screen.getByText(FIX_PROFILE))
    // default-light's --fg-primary.
    await expect(label.color).toBe('rgb(10, 10, 10)')
    await expect(label.textDecorationLine).toBe('underline')
    screen.getByRole('link', { name: FIX_PROFILE }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.cutOffNotice?.action?.onPress).toHaveBeenCalledTimes(1))
  },
}

// A sentence of one line, so the link's box is what could move the notice's row.
const noticeHeights = (
  viewport: string,
  tier: 'phone' | 'tablet' | 'desktop',
  link: number,
): StoryT => ({
  ...wrap,
  globals: { viewport: { value: viewport } },
  args: {
    ...baseProps,
    ...aiEntry,
    tier,
    cutOffNotice: { text: 'Cut off.', action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async () => {
    const fix = screen.getByRole('link', { name: FIX_PROFILE })
    await waitFor(() => expect(fix.getBoundingClientRect().height).toBe(link))
    // The row holding the sentence and the link: one 16 px line at every tier.
    await expect(fix.parentElement!.getBoundingClientRect().height).toBe(16)
  },
})

export const CutOffNoticePhoneHeights: StoryT = noticeHeights('phone390', 'phone', 44)

export const CutOffNoticeTabletHeights: StoryT = noticeHeights('tablet', 'tablet', 16)

export const CutOffNoticeDesktopHeights: StoryT = noticeHeights('desktop', 'desktop', 16)

/** Cut where the prompt and reply filled the window: the host passes no action. */
export const CutOffNoticeWindow: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    cutOffNotice: { text: NOTICE_WINDOW },
  },
  play: async () => {
    await expect(screen.getByText(NOTICE_WINDOW)).toBeVisible()
    expectNoticeBetweenProseAndFooter(NOTICE_WINDOW)
    expect(screen.queryByRole('link', { name: 'Fix profile' })).not.toBeInTheDocument()
  },
}

/** Stopped at the server's own limit: `Fix profile`, since a profile max output overrides it. */
export const CutOffNoticeUnknown: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    cutOffNotice: { text: NOTICE_UNKNOWN, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async ({ args }) => {
    await expect(screen.getByText(NOTICE_UNKNOWN)).toBeVisible()
    await userEvent.click(screen.getByRole('link', { name: 'Fix profile' }))
    await waitFor(() => expect(args.cutOffNotice?.action?.onPress).toHaveBeenCalledTimes(1))
  },
}

/** No finish signal arrived: says it may be incomplete, with nothing in the profile to fix. */
export const CutOffNoticeInterrupted: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, cutOffNotice: { text: NOTICE_INTERRUPTED } },
  play: async () => {
    await expect(screen.getByText(NOTICE_INTERRUPTED)).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Fix profile' })).not.toBeInTheDocument()
  },
}

/** A filter stopped the reply: names it, with nothing in the profile to fix. */
export const CutOffNoticeContentFilter: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, cutOffNotice: { text: NOTICE_CONTENT_FILTER } },
  play: async () => {
    await expect(screen.getByText(NOTICE_CONTENT_FILTER)).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Fix profile' })).not.toBeInTheDocument()
  },
}

/** Editing hides the head's toggles, their panels and the action cluster, not the notice. */
export const CutOffNoticeWhileEditing: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    editing: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
    cutOffNotice: { text: NOTICE_MAX_OUTPUT, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async () => {
    await expect(
      screen.getByRole('textbox', { name: t('reader:entryCard.editContent') }),
    ).toBeVisible()
    expect(screen.getByText(NOTICE_MAX_OUTPUT)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Fix profile' })).toBeVisible()
    // Under the editor's Save / Cancel row, above the footer.
    const save = screen.getByRole('button', { name: t('save') })
    const notice = screen.getByText(NOTICE_MAX_OUTPUT)
    const footer = screen.getByText(baseProps.worldTimeLabel)
    expect(save.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(
      0,
    )
    expect(
      notice.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeGreaterThan(0)
  },
}

/** `Fix profile` only navigates, which a run never gates (principles.md → What's not gated). */
export const CutOffNoticeActionWhileDisabled: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    disabled: true,
    disabledReason: 'Generation is in flight. Cancel to edit.',
    cutOffNotice: { text: NOTICE_MAX_OUTPUT, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('link', { name: 'Fix profile' }))
    await waitFor(() => expect(args.cutOffNotice?.action?.onPress).toHaveBeenCalledTimes(1))
  },
}

// A card in a 360 px reader: less the scrollbar's 10 px gutter and the row's 28 px either side.
const PHONE_CARD_PX = 360 - 10 - 2 * 28
const phoneWidthDecorator = (Story: () => ReactElement) => (
  <View testID="phone-frame" style={{ width: PHONE_CARD_PX }}>
    <Story />
  </View>
)

/**
 * A sentence too long for one line wraps beside the glyph; the glyph never sits alone above it.
 * `Fix profile` takes the phone's 44 px tap floor without moving anything.
 */
export const CutOffNoticePhoneWidth: StoryT = {
  decorators: [phoneWidthDecorator],
  args: {
    ...baseProps,
    ...aiEntry,
    tier: 'phone',
    cutOffNotice: { text: NOTICE_UNKNOWN, action: { label: FIX_PROFILE, onPress: fn() } },
  },
  play: async () => {
    const text = screen.getByText(NOTICE_UNKNOWN)
    // The nearest ancestor holding an svg is the notice row, whichever way it nests the text.
    let row = text.parentElement
    while (row != null && row.querySelector('svg') == null) row = row.parentElement
    const glyph = row?.querySelector('svg')
    if (glyph == null) throw new Error('cut-off glyph not found')
    const textRect = text.getBoundingClientRect()
    const glyphRect = glyph.getBoundingClientRect()
    const lineHeight = parseFloat(getComputedStyle(text).lineHeight)
    // The sentence is long enough to wrap at a phone card's width.
    expect(textRect.height).toBeGreaterThan(lineHeight * 1.5)
    expect(glyphRect.left).toBeLessThan(textRect.left)
    expect(Math.abs(glyphRect.top - textRect.top)).toBeLessThan(lineHeight)

    // docs/ui/foundations/mobile/touch.md: the reader is a web document on native, so no hitSlop.
    const link = screen.getByRole('link', { name: FIX_PROFILE })
    const linkRect = link.getBoundingClientRect()
    const labelRect = within(link).getByText(FIX_PROFILE).getBoundingClientRect()
    expect(linkRect.height).toBeGreaterThanOrEqual(44)
    // Hit-tested at both edges: a later sibling painting over the box would take that strip.
    const x = linkRect.left + linkRect.width / 2
    expect(link.contains(document.elementFromPoint(x, linkRect.top + 1))).toBe(true)
    expect(link.contains(document.elementFromPoint(x, linkRect.bottom - 1))).toBe(true)
    // The label keeps its place: right under the sentence, the footer's own margin below it.
    const footerRect = screen.getByText(baseProps.worldTimeLabel).getBoundingClientRect()
    expect(labelRect.top - textRect.bottom).toBeLessThan(lineHeight / 2)
    expect(footerRect.top - labelRect.bottom).toBeLessThan(lineHeight)
  },
}

const noticeAction = { label: FIX_PROFILE, onPress: fn() }

/** The slot is `ai_reply`'s alone: every other kind given the prop renders no notice. */
export const CutOffNoticeOnlyOnAiReply: StoryT = {
  parameters: { layout: 'padded' },
  render: () => (
    <View className="flex-col gap-4" style={{ maxWidth: 700 }}>
      <EntryCard
        tier="desktop"
        kind="ai_reply"
        content="At the next bend, a figure in dust-grey waits."
        cutOffNotice={{ text: 'Notice on ai_reply', action: noticeAction }}
      />
      <EntryCard
        tier="desktop"
        kind="user_action"
        content="I keep riding."
        cutOffNotice={{ text: 'Notice on user_action', action: noticeAction }}
      />
      <EntryCard
        tier="desktop"
        kind="opening"
        content="The road from Ironshore is empty for a hundred miles."
        cutOffNotice={{ text: 'Notice on opening', action: noticeAction }}
      />
      <EntryCard
        tier="desktop"
        kind="streaming"
        streamingPhase="reply"
        content="The figure raises a single gloved"
        cutOffNotice={{ text: 'Notice on streaming', action: noticeAction }}
      />
      <EntryCard
        tier="desktop"
        kind="system"
        content="Provider returned 503."
        cutOffNotice={{ text: 'Notice on system', action: noticeAction }}
      />
    </View>
  ),
  play: async () => {
    await expect(screen.getByText('Notice on ai_reply')).toBeVisible()
    for (const kind of ['user_action', 'opening', 'streaming', 'system']) {
      expect(screen.queryByText(`Notice on ${kind}`)).not.toBeInTheDocument()
    }
    expect(screen.getAllByRole('link', { name: 'Fix profile' })).toHaveLength(1)
  },
}

/**
 * The gate is held: the row's controls refuse, the prose does not change
 * shade. Reading is never gated (principles.md → What's not gated), and the
 * streaming card renders without `disabled` — a dim here would make the text
 * shift the frame a turn commits and shift back when it settles.
 */
export const Disabled: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: 'The figure raises a single gloved hand.',
    meta: aiMeta,
    disabled: true,
    disabledReason: 'Generation is in flight. Cancel to edit.',
  },
  play: async () => {
    // A gated IconAction is named by its reason. With neither split prop set, `disabled`
    // gates all five: pencil, regenerate, branch, flip era, delete.
    const gated = await screen.findAllByRole('button', {
      name: 'Generation is in flight. Cancel to edit.',
    })
    expect(gated).toHaveLength(5)
    for (const button of gated) expect(button).toBeDisabled()
  },
}

const PASS_REASON = 'Updating memory. Cancel to edit.'

/** Older reply during a pass: ↻ and × interrupt it and stay live; the rest keep the whole gate. */
export const OlderEntryDuringPass: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: true,
    reversalDisabled: false,
  },
  play: async ({ args }) => {
    const regenerate = await screen.findByRole('button', {
      name: t('reader:entryCard.regenerate'),
    })
    expect(regenerate).not.toBeDisabled()
    expect(
      screen.getByRole('button', { name: t('reader:entryCard.deleteEntry') }),
    ).not.toBeDisabled()
    // Pencil, branch and flip era, each renamed by the reason while gated.
    const gated = screen.getAllByRole('button', { name: PASS_REASON })
    expect(gated).toHaveLength(3)
    for (const button of gated) expect(button).toBeDisabled()
    expect(
      screen.queryByRole('button', { name: t('reader:worldTimeEdit.title') }),
    ).not.toBeInTheDocument()

    await userEvent.click(regenerate)
    await waitFor(() => expect(args.onRegen).toHaveBeenCalledTimes(1))
  },
}

/** The head turn's reply during a pass: its pencil joins ↻ and × as a live head reversal. */
export const HeadTurnDuringPass: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    onCloseChapterHere: fn(),
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: false,
    reversalDisabled: false,
  },
  play: async ({ args }) => {
    const pencil = await screen.findByRole('button', { name: t('reader:entryCard.editEntry') })
    expect(pencil).not.toBeDisabled()
    expect(
      screen.getByRole('button', { name: t('reader:entryCard.regenerate') }),
    ).not.toBeDisabled()
    expect(
      screen.getByRole('button', { name: t('reader:entryCard.deleteEntry') }),
    ).not.toBeDisabled()
    // Branch, flip era and Close chapter here are no head reversal.
    const gated = screen.getAllByRole('button', { name: PASS_REASON })
    expect(gated).toHaveLength(3)
    for (const button of gated) expect(button).toBeDisabled()

    await userEvent.click(pencil)
    await waitFor(() => expect(args.onEdit).toHaveBeenCalledTimes(1))
  },
}

/** Editing the head turn's action during a pass: every edit-mode control follows `editDisabled`. */
export const HeadTurnEditDuringPass: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    disabled: true,
    editDisabled: false,
    reversalDisabled: false,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async ({ args }) => {
    const textarea = await screen.findByRole('textbox', {
      name: t('reader:entryCard.editContent'),
    })
    expect(textarea).not.toHaveAttribute('readonly')
    expect(
      screen.getByRole('button', { name: t('reader:entryCard.saveAndRegenerate') }),
    ).not.toBeDisabled()
    expect(screen.getByRole('button', { name: t('cancel') })).not.toBeDisabled()
    const save = screen.getByRole('button', { name: t('save') })
    expect(save).not.toBeDisabled()

    await userEvent.click(save)
    await waitFor(() => expect(args.onCommitEdit).toHaveBeenCalledTimes(1))
  },
}

const RERUN_REASON = t('generationGate.chapterCloseRerun')

/**
 * Save & regenerate is a save then a regenerate: with the reversal gate held it stays off,
 * so a saved edit is never followed by a refused regenerate. Plain Save follows `editDisabled`.
 */
export const SaveAndRegenerateWaitsOnReversalGate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    disabled: true,
    disabledReason: RERUN_REASON,
    editDisabled: false,
    reversalDisabled: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    const saveAndRegen = await screen.findByRole('button', {
      name: t('reader:entryCard.saveAndRegenerate'),
    })
    expect(saveAndRegen).toBeDisabled()
    // The held button alone carries the gate's tooltip.
    const tooltips = screen.getAllByTitle(RERUN_REASON)
    expect(tooltips).toHaveLength(1)
    expect(tooltips[0]).toContainElement(saveAndRegen)
    expect(screen.getByRole('button', { name: t('save') })).not.toBeDisabled()
  },
}

/** A clean draft holds Save & regenerate under a live reversal gate, but no gate holds it. */
export const PristineDraftDuringPassNamesNoGate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    editDirty: false,
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: false,
    reversalDisabled: false,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    expect(
      await screen.findByRole('button', { name: t('reader:entryCard.saveAndRegenerate') }),
    ).toBeDisabled()
    expect(screen.queryByTitle(PASS_REASON)).toBeNull()
  },
}

/** An editor the gate holds names it on both saves; Cancel writes nothing, so it stays live. */
export const EditDuringRunNamesTheGate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: true,
    reversalDisabled: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async ({ args }) => {
    const save = await screen.findByRole('button', { name: t('save') })
    const saveAndRegen = screen.getByRole('button', {
      name: t('reader:entryCard.saveAndRegenerate'),
    })
    expect(save).toBeDisabled()
    expect(saveAndRegen).toBeDisabled()
    const tooltips = screen.getAllByTitle(PASS_REASON)
    expect(tooltips).toHaveLength(2)
    expect(tooltips.some((tip) => tip.contains(save))).toBe(true)
    expect(tooltips.some((tip) => tip.contains(saveAndRegen))).toBe(true)

    const cancel = screen.getByRole('button', { name: t('cancel') })
    expect(cancel).not.toBeDisabled()
    await userEvent.click(cancel)
    await waitFor(() => expect(args.onCancelEdit).toHaveBeenCalledTimes(1))
  },
}

const LEAD_REASON = t('reader:composerLeadMissing')
const EDIT_FOCUS_REASON = t('reader:editFocus.held')

/** The branch can't start a turn: ↻ waits with the reason; × and the non-turn actions stay live. */
export const TurnStartRefusedHoldsRegenerate: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, turnStartReason: LEAD_REASON },
  play: async ({ args }) => {
    // A gated IconAction is named by its reason.
    const regenerate = await screen.findByRole('button', { name: LEAD_REASON })
    expect(regenerate).toBeDisabled()
    expect(
      screen.queryByRole('button', { name: t('reader:entryCard.regenerate') }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('reader:entryCard.editEntry') })).not.toBeDisabled()
    expect(
      screen.getByRole('button', { name: t('reader:entryCard.branchFromHere') }),
    ).not.toBeDisabled()
    const remove = screen.getByRole('button', { name: t('reader:entryCard.deleteEntry') })
    expect(remove).not.toBeDisabled()
    await userEvent.click(remove)
    await waitFor(() => expect(args.onDelete).toHaveBeenCalledTimes(1))
    expect(args.onRegen).not.toHaveBeenCalled()
  },
}

/** The gate outranks the turn-start reason: a ↻ the gate holds names the gate's run. */
export const GateReasonWinsOverTurnStart: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: true,
    reversalDisabled: true,
    turnStartReason: LEAD_REASON,
  },
  play: async () => {
    // Pencil, regenerate, branch, flip era and delete, each renamed by the gate's reason.
    const gated = await screen.findAllByRole('button', { name: PASS_REASON })
    expect(gated).toHaveLength(5)
    expect(screen.queryByRole('button', { name: LEAD_REASON })).not.toBeInTheDocument()
  },
}

/** Edit focus elsewhere yields to the turn-start reason; cancelling the edit wouldn't clear it. */
export const TurnStartOutranksEditFocus: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    held: true,
    heldReason: EDIT_FOCUS_REASON,
    turnStartReason: LEAD_REASON,
  },
  play: async () => {
    expect(await screen.findByRole('button', { name: LEAD_REASON })).toBeDisabled()
    // Pencil, branch, flip era and delete wait on the edit.
    expect(screen.getAllByRole('button', { name: EDIT_FOCUS_REASON })).toHaveLength(4)
  },
}

/** Save & regenerate starts a turn, so it waits on the reason before saving; Save stays live. */
export const TurnStartRefusedHoldsSaveAndRegenerate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    turnStartReason: LEAD_REASON,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async ({ args }) => {
    const saveAndRegen = await screen.findByRole('button', {
      name: t('reader:entryCard.saveAndRegenerate'),
    })
    expect(saveAndRegen).toBeDisabled()
    const tooltips = screen.getAllByTitle(LEAD_REASON)
    expect(tooltips).toHaveLength(1)
    expect(tooltips[0]).toContainElement(saveAndRegen)
    const save = screen.getByRole('button', { name: t('save') })
    expect(save).not.toBeDisabled()
    await userEvent.click(save)
    await waitFor(() => expect(args.onCommitEdit).toHaveBeenCalledTimes(1))
    expect(args.onCommitEditAndRegen).not.toHaveBeenCalled()
  },
}

/** The gate outranks the turn-start reason on Save & regenerate too: it names the gate's run. */
export const GateReasonWinsOverTurnStartOnSaveAndRegenerate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    editing: true,
    disabled: true,
    disabledReason: PASS_REASON,
    editDisabled: false,
    reversalDisabled: true,
    turnStartReason: LEAD_REASON,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCommitEditAndRegen: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    const saveAndRegen = await screen.findByRole('button', {
      name: t('reader:entryCard.saveAndRegenerate'),
    })
    expect(saveAndRegen).toBeDisabled()
    const tooltips = screen.getAllByTitle(PASS_REASON)
    expect(tooltips).toHaveLength(1)
    expect(tooltips[0]).toContainElement(saveAndRegen)
    expect(screen.queryByTitle(LEAD_REASON)).toBeNull()
    expect(screen.queryByRole('button', { name: LEAD_REASON })).not.toBeInTheDocument()
  },
}

/** A turn failure's Retry resubmits a turn, so it waits on the reason; Dismiss stays live. */
export const TurnStartRefusedHoldsRetry: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: 'Generation failed.',
    onRetry: fn(),
    onDismiss: fn(),
    turnStartReason: LEAD_REASON,
  },
  play: async ({ args }) => {
    const retry = await screen.findByRole('button', { name: /Retry/ })
    expect(retry).toBeDisabled()
    const tooltips = screen.getAllByTitle(LEAD_REASON)
    expect(tooltips).toHaveLength(1)
    expect(tooltips[0]).toContainElement(retry)
    const dismiss = screen.getByRole('button', { name: /Dismiss/ })
    expect(dismiss).not.toBeDisabled()
    await userEvent.click(dismiss)
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalledTimes(1))
    expect(args.onRetry).not.toHaveBeenCalled()
  },
}

export const NoWorldTime: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    worldTimeLabel: undefined,
    kind: 'ai_reply',
    content: 'The figure raises a single gloved hand.',
    meta: aiMeta,
  },
}

export const NoFlipEra: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    onFlipEra: undefined,
    kind: 'ai_reply',
    content: 'The figure raises a single gloved hand.',
    meta: aiMeta,
  },
}

export const ReasoningTogglesOnBrainClick: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: 'The figure raises a hand.',
    meta: aiMeta,
    reasoning: 'Lean on restraint, not combat.',
  },
  play: async () => {
    const brain = screen.getByRole('button', { name: 'Show reasoning' })
    // Reasoning hidden initially.
    expect(screen.queryByText('Lean on restraint, not combat.')).not.toBeInTheDocument()
    await userEvent.click(brain)
    await waitFor(() =>
      expect(screen.getByText('Lean on restraint, not combat.')).toBeInTheDocument(),
    )
    // Toggle back.
    const closer = screen.getByRole('button', { name: 'Hide reasoning' })
    await userEvent.click(closer)
    await waitFor(() =>
      expect(screen.queryByText('Lean on restraint, not combat.')).not.toBeInTheDocument(),
    )
  },
}

// Nothing between the narrative island and the reader's scroller clips
// overflow, so anything that refuses to wrap escapes the card and gives that
// scroller a horizontal axis. scrollWidth reports overflowing content even
// under overflow: visible, which is what makes the leak measurable here.
async function expectReasoningStaysInsideCard(canvasElement: HTMLElement) {
  await userEvent.click(screen.getByRole('button', { name: 'Show reasoning' }))
  const island = await waitFor(() => {
    const found = canvasElement.querySelector<HTMLElement>('.narrative-html')
    expect(found).not.toBeNull()
    return found as HTMLElement
  })
  expect(island.scrollWidth).toBeLessThanOrEqual(island.clientWidth)
}

/**
 * Reasoning streams arrive indented, which `marked` reads as an indented code
 * block — and `<pre>` defaults to `white-space: pre`, which suppresses line
 * breaking outright.
 */
export const ReasoningIndentedBlockWraps: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: 'The floorboards were cool beneath her bare feet.',
    meta: aiMeta,
    reasoning: `Maya [c1].
Write the next beat as prose. Do not break character or address the reader.

    *   *Current state:* Maya is moving from her bedroom to the kitchen.
    *   *Goal:* Expand on the sensory details of the walk and her arrival in the kitchen, maintaining the established "mundane" and "safe" tone, while potentially hinting at something.
`,
  },
  play: async ({ canvasElement }) => {
    await expectReasoningStaysInsideCard(canvasElement)
  },
}

/**
 * The second escape route, independent of the code-block one: an unbroken run
 * of characters has no break opportunity for normal wrapping to take.
 */
export const ReasoningLongTokenWraps: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: 'The floorboards were cool beneath her bare feet.',
    meta: aiMeta,
    reasoning: `Considering the retrieval key ${'x'.repeat(400)} before drafting.`,
  },
  play: async ({ canvasElement }) => {
    await expectReasoningStaysInsideCard(canvasElement)
  },
}

export const SystemRetryFires: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: 'Generation failed.',
    onRetry: fn(),
    onDismiss: fn(),
  } satisfies EntryCardProps,
  play: async ({ args }) => {
    const retry = screen.getByRole('button', { name: /Retry/ })
    await userEvent.click(retry)
    await waitFor(() => expect(args.onRetry).toHaveBeenCalledTimes(1))
  },
}

const HELD_SHORT = 'I open the letter.'
const HELD_LONG =
  '"Tomas, wait. Before you go, tell me what the captain said about the ledger, and why the seal on the letter was already broken when it reached me. If you knew, I\'d rather hear it from you now than from her tonight.\n\nAnd if you didn\'t know, then someone in this house opened it before you carried it up the stairs." I said.'
const SYSTEM_DETAIL = 'network: Rate limit reached. Try again in 20 s.'
const SYSTEM_CONTENT = 'LLM call failed.'

// A function matcher: the default one collapses the quote's line breaks.
function heldQuote(): HTMLElement {
  return screen.getByText((_, node) => node?.textContent === HELD_LONG)
}

function quoteLines(quote: HTMLElement): number {
  return quote.getBoundingClientRect().height / parseFloat(getComputedStyle(quote).lineHeight)
}

/** Kept text that fits its two lines: the quote and its custody line, no `Show all`. */
export const SystemHeldTextShort: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_SHORT,
    detail: SYSTEM_DETAIL,
    onCopy: fn(),
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const quote = await screen.findByText(HELD_SHORT)
    expect(quote).toBeVisible()
    expect(screen.getByText(t('reader:systemEntry.heldTextLabel'))).toBeVisible()
    expect(screen.getByText(t('reader:systemEntry.heldTextCustody'))).toBeVisible()
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.showAll') }),
    ).not.toBeInTheDocument()
    // Above the buttons; the disclosure under them.
    const retry = screen.getByRole('button', { name: /Retry/ })
    const details = screen.getByRole('button', { name: t('reader:systemEntry.details') })
    expect(quote.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(retry.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

/** Kept text past two lines clamps; `Show all` opens it verbatim, `Show less` clamps it again. */
export const SystemHeldTextClamped: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    onCopy: fn(),
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const showAll = await screen.findByRole('button', { name: t('reader:systemEntry.showAll') })
    const quote = heldQuote()
    expect(quoteLines(quote)).toBeCloseTo(2, 0)
    await userEvent.click(showAll)
    const showLess = await screen.findByRole('button', { name: t('reader:systemEntry.showLess') })
    expect(showLess).toHaveAttribute('aria-expanded', 'true')
    expect(quoteLines(quote)).toBeGreaterThan(3)
    // A text node with its line breaks: what Dismiss would put back.
    expect(quote.textContent).toBe(HELD_LONG)
    await userEvent.click(showLess)
    await waitFor(() => expect(quoteLines(quote)).toBeCloseTo(2, 0))
  },
}

// One paragraph: the line break in HELD_LONG never fits two lines at any width.
const HELD_PARAGRAPH =
  'I lean over the ledger and trace the broken seal with one finger, then look up at Tomas and wait.'

const resizableFrameDecorator = (Story: () => ReactElement) => (
  <View testID="resizable-frame" style={{ width: 260 }}>
    <Story />
  </View>
)

/** `Show all` follows the card's width: gone once the text fits two lines, back when it doesn't. */
export const SystemHeldTextRemeasures: StoryT = {
  decorators: [resizableFrameDecorator],
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_PARAGRAPH,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const frame = screen.getByTestId('resizable-frame')
    const showAll = { name: t('reader:systemEntry.showAll') }
    expect(await screen.findByRole('button', showAll)).toBeVisible()
    frame.style.width = '1100px'
    await waitFor(() => expect(screen.queryByRole('button', showAll)).not.toBeInTheDocument())
    frame.style.width = '260px'
    expect(await screen.findByRole('button', showAll)).toBeVisible()
  },
}

const HELD_MARKUP = 'I *lean* in. <b>Now.</b>'

/** Plain text, never markdown: the asterisks and the tag the user typed stay literal. */
export const SystemHeldTextPlain: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_MARKUP,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const quote = await screen.findByText(HELD_MARKUP)
    expect(quote.querySelector('b, em, strong')).toBeNull()
  },
}

/** `Details` opens the detail with its copy button; each copy passes its string verbatim. */
export const SystemDetailsOpen: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_SHORT,
    detail: SYSTEM_DETAIL,
    onCopy: fn(),
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async ({ args }) => {
    const toggle = await screen.findByRole('button', { name: t('reader:systemEntry.details') })
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.copyDetails') }),
    ).not.toBeInTheDocument()
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText(SYSTEM_DETAIL)).toBeVisible()

    await userEvent.click(screen.getByRole('button', { name: t('reader:systemEntry.copyDetails') }))
    await waitFor(() => expect(args.onCopy).toHaveBeenLastCalledWith(SYSTEM_DETAIL))
    await userEvent.click(
      screen.getByRole('button', { name: t('reader:systemEntry.copyHeldText') }),
    )
    await waitFor(() => expect(args.onCopy).toHaveBeenLastCalledWith(HELD_SHORT))

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(SYSTEM_DETAIL)).not.toBeInTheDocument()
  },
}

/** No `onCopy`, no copy buttons: neither on the quote nor in the open detail. */
export const SystemWithoutCopy: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_SHORT,
    detail: SYSTEM_DETAIL,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('reader:systemEntry.details') }),
    )
    expect(await screen.findByText(SYSTEM_DETAIL)).toBeVisible()
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.copyHeldText') }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.copyDetails') }),
    ).not.toBeInTheDocument()
  },
}

/** A held entry: kept text, no detail, so no `Details`; Dismiss alone. */
export const SystemHeldNoDetail: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: t('reader:systemEntry.failure.memoryHeld'),
    heldText: HELD_SHORT,
    onCopy: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    expect(await screen.findByText(HELD_SHORT)).toBeVisible()
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.details') }),
    ).not.toBeInTheDocument()
  },
}

/** A close that failed a Send: its own copy, `Retry` and `Dismiss`, no fix. */
export const SystemCloseFailed: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: t('reader:systemEntry.failure.close'),
    detail: "network: the provider couldn't be reached: Failed to fetch",
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async ({ args }) => {
    expect(await screen.findByText(/Chapter close failed/)).toBeVisible()
    expect(screen.getByRole('button', { name: /Dismiss/ })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    await waitFor(() => expect(args.onRetry).toHaveBeenCalledTimes(1))
  },
}

/** A close whose agent has no profile: the fix, then `Retry`, then `Dismiss`. */
export const SystemCloseConfigFix: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: t('reader:systemEntry.failure.closeNoProfileAssigned'),
    fixAction: { label: t('reader:systemEntry.assignProfile'), onPress: fn() },
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async ({ args }) => {
    const fix = await screen.findByRole('button', { name: 'Assign profile' })
    const retry = screen.getByRole('button', { name: /Retry/ })
    const dismiss = screen.getByRole('button', { name: /Dismiss/ })
    expect(fix.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(retry.compareDocumentPosition(dismiss) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(fix)
    await waitFor(() => expect(args.fixAction?.onPress).toHaveBeenCalledTimes(1))
  },
}

/** A committed close Retry whose text the composer couldn't take: the notice holds it. */
export const SystemCloseResolved: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: t('reader:systemEntry.closeResolvedTextKept'),
    heldText: HELD_SHORT,
    onCopy: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    expect(await screen.findByText(/^Chapter closed\./)).toBeVisible()
    expect(await screen.findByText(HELD_SHORT)).toBeVisible()
    expect(screen.getByRole('button', { name: /Dismiss/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
  },
}

/** A close Retry that found nothing owed, its text kept the same way. */
export const SystemCloseNothingOwed: StoryT = {
  ...SystemCloseResolved,
  args: {
    ...SystemCloseResolved.args,
    content: t('reader:systemEntry.closeNothingOwedTextKept'),
  },
  play: async () => {
    expect(await screen.findByText(/^Nothing left to close\./)).toBeVisible()
    expect(await screen.findByText(HELD_SHORT)).toBeVisible()
    expect(screen.getByRole('button', { name: /Dismiss/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
  },
}

/** An empty detail has nothing to disclose: no `Details` toggle opening onto nothing. */
export const SystemEmptyDetail: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    detail: '',
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    expect(await screen.findByRole('button', { name: /Retry/ })).toBeVisible()
    expect(
      screen.queryByRole('button', { name: t('reader:systemEntry.details') }),
    ).not.toBeInTheDocument()
  },
}

const LONG_DETAIL =
  'unknown: 400 Bad Request: https://api.example.invalid/v1/chat/completions?model=qwen2.5-14b-instruct-q4_k_m&request_id=req_8f3a6c1e2d9b4a7f8e6c5d4b3a2f1e0d'

// Hit-tested at both edges: a later sibling painting over the box would take that strip.
function expectPhoneTapZone(button: HTMLElement) {
  const rect = button.getBoundingClientRect()
  expect(rect.height).toBeGreaterThanOrEqual(44)
  const x = rect.left + Math.min(rect.width / 2, 8)
  expect(button.contains(document.elementFromPoint(x, rect.top + 1))).toBe(true)
  expect(button.contains(document.elementFromPoint(x, rect.bottom - 1))).toBe(true)
}

/**
 * At phone width: the toggles take the 44 px tap floor, open or closed, and a long URL and a row of
 * three buttons wrap.
 */
export const SystemPhoneWidth: StoryT = {
  decorators: [phoneWidthDecorator],
  args: {
    kind: 'system',
    tier: 'phone',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    detail: LONG_DETAIL,
    onCopy: fn(),
    fixAction: { label: t('reader:systemEntry.switchEmbedder'), onPress: fn() },
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const showAll = await screen.findByRole('button', { name: t('reader:systemEntry.showAll') })
    const details = screen.getByRole('button', { name: t('reader:systemEntry.details') })
    expectPhoneTapZone(showAll)
    expectPhoneTapZone(details)
    // The buttons keep their own tap zones under the toggle's padding.
    const retry = screen.getByRole('button', { name: /Retry/ })
    const retryRect = retry.getBoundingClientRect()
    const retryX = retryRect.left + retryRect.width / 2
    expect(retry.contains(document.elementFromPoint(retryX, retryRect.bottom - 1))).toBe(true)

    await userEvent.click(showAll)
    expectPhoneTapZone(
      await screen.findByRole('button', { name: t('reader:systemEntry.showLess') }),
    )
    await userEvent.click(details)
    const detail = await screen.findByText(LONG_DETAIL)
    // Open, the detail follows the toggle and would otherwise take its padding's strip.
    expectPhoneTapZone(details)
    const copy = screen.getByRole('button', { name: t('reader:systemEntry.copyDetails') })
    const copyRect = copy.getBoundingClientRect()
    const copyX = copyRect.left + copyRect.width / 2
    expect(copy.contains(document.elementFromPoint(copyX, copyRect.top + 1))).toBe(true)
    const frame = screen.getByTestId('phone-frame')
    expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth)
    expect(detail.getBoundingClientRect().right).toBeLessThanOrEqual(
      frame.getBoundingClientRect().right,
    )
  },
}

const DETAIL_MULTILINE = 'unknown: 400 Bad Request\n{\n  "error": "context length exceeded"\n}'

/** A run holds the gate: each action waits and says why, the copy buttons and toggles stay live. */
export const SystemLiveWhileDisabled: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    detail: DETAIL_MULTILINE,
    onCopy: fn(),
    fixAction: { label: 'Assign profile', onPress: fn() },
    onRetry: fn(),
    onDismiss: fn(),
    disabled: true,
    disabledReason: 'Generation is in flight. Cancel to edit.',
  },
  play: async ({ args }) => {
    await screen.findByRole('button', { name: /Retry/ })
    for (const name of [/Assign profile/, /Retry/, /Dismiss/]) {
      const action = screen.getByRole('button', { name })
      expect(action).toBeDisabled()
      expect(action.closest('[title]')).toHaveAttribute(
        'title',
        'Generation is in flight. Cancel to edit.',
      )
    }

    await userEvent.click(screen.getByRole('button', { name: t('reader:systemEntry.showAll') }))
    expect(
      await screen.findByRole('button', { name: t('reader:systemEntry.showLess') }),
    ).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: t('reader:systemEntry.details') }))
    // Identity normalizer: the default one collapses the detail's line breaks.
    expect(await screen.findByText(DETAIL_MULTILINE, { normalizer: (text) => text })).toBeVisible()
    await userEvent.click(
      screen.getByRole('button', { name: t('reader:systemEntry.copyHeldText') }),
    )
    await userEvent.click(screen.getByRole('button', { name: t('reader:systemEntry.copyDetails') }))
    await waitFor(() => expect(args.onCopy).toHaveBeenCalledTimes(2))
    // Verbatim: line breaks and indentation reach the clipboard as stored.
    expect(args.onCopy).toHaveBeenNthCalledWith(1, HELD_LONG)
    expect(args.onCopy).toHaveBeenNthCalledWith(2, DETAIL_MULTILINE)
  },
}

// Spacers on both sides, so a collapse never clamps scrollTop; no scroll anchoring, so only the
// card moves the scroller.
const revealScrollerDecorator = (Story: () => ReactElement) => (
  <div
    data-testid="reveal-scroller"
    style={{ width: 600, height: 260, overflowY: 'auto', overflowAnchor: 'none' }}
  >
    <View style={{ height: 600 }} />
    <Story />
    <View style={{ height: 600 }} />
  </div>
)

function revealScroller(): HTMLElement {
  return screen.getByTestId('reveal-scroller')
}

// Lines `edge` up with the scroller's bottom, so whatever it opens lands below the fold.
function alignToBottom(edge: HTMLElement) {
  const scroller = revealScroller()
  scroller.scrollTop +=
    edge.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom
}

// `block: 'nearest'` from below the fold: the block's bottom lands on the scroller's, no further.
function expectAtFold(block: HTMLElement) {
  const fold = revealScroller().getBoundingClientRect().bottom
  expect(Math.abs(block.getBoundingClientRect().bottom - fold)).toBeLessThanOrEqual(2)
}

/** Opening `Details` below the fold scrolls just far enough to show it. */
export const SystemRevealDetails: StoryT = {
  decorators: [revealScrollerDecorator],
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    detail: SYSTEM_DETAIL,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const toggle = await screen.findByRole('button', { name: t('reader:systemEntry.details') })
    alignToBottom(toggle)
    const scroller = revealScroller()
    const before = scroller.scrollTop
    await userEvent.click(toggle)
    const detail = await screen.findByText(SYSTEM_DETAIL)
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(before))
    expectAtFold(detail)
  },
}

/** `Show all` grows the quote past the fold; the reader follows just far enough to show it. */
export const SystemRevealHeldText: StoryT = {
  decorators: [revealScrollerDecorator],
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    const showAll = await screen.findByRole('button', { name: t('reader:systemEntry.showAll') })
    const quote = heldQuote()
    // The toggle in view: clicking one below the fold would scroll it in through focus alone.
    alignToBottom(showAll)
    const scroller = revealScroller()
    const before = scroller.scrollTop
    await userEvent.click(showAll)
    await screen.findByRole('button', { name: t('reader:systemEntry.showLess') })
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(before))
    expectAtFold(quote)
  },
}

/** A held entry mounting below the fold scrolls nothing: only a tap reveals. */
export const SystemRevealNotOnMount: StoryT = {
  decorators: [revealScrollerDecorator],
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    await screen.findByRole('button', { name: t('reader:systemEntry.showAll') })
    const scroller = revealScroller()
    expect(scroller.scrollTop).toBe(0)
    expect(heldQuote().getBoundingClientRect().top).toBeGreaterThan(
      scroller.getBoundingClientRect().bottom,
    )
  },
}

/** Collapsing the quote with its top scrolled past leaves the reader where it is. */
export const SystemCollapseMovesNothing: StoryT = {
  decorators: [revealScrollerDecorator],
  args: {
    kind: 'system',
    tier: 'desktop',
    content: SYSTEM_CONTENT,
    heldText: HELD_LONG,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('reader:systemEntry.showAll') }),
    )
    const showLess = await screen.findByRole('button', { name: t('reader:systemEntry.showLess') })
    const quote = heldQuote()
    const scroller = revealScroller()
    // The quote's top 20 px above the scroller's, so a reveal would scroll back; Show less in view.
    scroller.scrollTop +=
      quote.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 20
    const before = scroller.scrollTop
    await userEvent.click(showLess)
    await waitFor(() => expect(quoteLines(quote)).toBeCloseTo(2, 0))
    expect(scroller.scrollTop).toBe(before)
  },
}

export const KindMatrix: StoryT = {
  parameters: { layout: 'padded' },
  render: () => (
    <View className="flex-col gap-4" style={{ maxWidth: 700 }}>
      <EntryCard
        tier="desktop"
        kind="opening"
        content="The road from Ironshore is empty for a hundred miles."
        worldTimeLabel="Day 1 · 06:00"
        meta={{ tokens: { prompt: 1120, completion: 89 } }}
        onEdit={fn()}
        onBranch={fn()}
        onFlipEra={fn()}
      />
      <EntryCard
        tier="desktop"
        kind="user_action"
        content="I keep riding."
        worldTimeLabel="Day 1 · 06:05"
        onEdit={fn()}
        onDelete={fn()}
        onFlipEra={fn()}
      />
      <EntryCard
        tier="desktop"
        kind="ai_reply"
        content="At the next bend, a figure in dust-grey waits."
        worldTimeLabel="Day 1 · 09:14"
        meta={aiMeta}
        reasoning="Setup the warden encounter."
        onEdit={fn()}
        onDelete={fn()}
        onRegen={fn()}
        onBranch={fn()}
        onFlipEra={fn()}
      />
      <EntryCard
        tier="desktop"
        kind="streaming"
        streamingPhase="reasoning"
        content=""
        reasoning="Working out the warden's first words…"
      />
      <EntryCard
        tier="desktop"
        kind="system"
        content="Provider returned 503."
        detail="Model service temporarily unavailable."
        onRetry={fn()}
        onDismiss={fn()}
      />
    </View>
  ),
}

export const ThemeMatrix: StoryT = {
  parameters: { layout: 'padded' },
  render: () => (
    <View className="flex-col gap-3">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="overflow-hidden rounded-md border border-border bg-bg-base p-3"
        >
          <View className="pb-2">
            <Text variant="muted" size="xs">
              {t.name}
            </Text>
          </View>
          <View className="flex-col gap-3">
            <EntryCard
              tier="desktop"
              kind="user_action"
              content="I keep riding."
              worldTimeLabel="Day 1 · 06:05"
              onEdit={fn()}
              onDelete={fn()}
            />
            <EntryCard
              tier="desktop"
              kind="ai_reply"
              content="At the next bend, a figure in dust-grey waits."
              worldTimeLabel="Day 1 · 09:14"
              meta={aiMeta}
              onEdit={fn()}
              onDelete={fn()}
              onRegen={fn()}
              onBranch={fn()}
            />
          </View>
        </View>
      ))}
    </View>
  ),
}

export const MarkdownRendering: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content:
      '## Storm break\n\nThe watchmen scatter. **Sable** notices, *quietly*:\n\n- a torn cloak by the well\n- footprints heading inland\n\n```\nthree strikes, then silence\n```',
    meta: aiMeta,
  },
}

export const RichContent: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: [
      'A styled scene card:',
      '',
      '<div style="background: linear-gradient(135deg, #1f2937, #4c1d95); padding: 12px; border-radius: 8px; color: #f9fafb">',
      '<style>@keyframes pulse { 50% { opacity: 0.5 } } .glow { animation: pulse 2s infinite }</style>',
      '<span class="glow">The beacon pulses.</span>',
      '</div>',
      '',
      '| Name | Role |',
      '| ---- | ---- |',
      '| Ana  | Scout |',
    ].join('\n'),
    meta: aiMeta,
  },
}

const LIST_CONTENT = '1984. It was cold.\n\nShe packed:\n\n- a torn cloak\n- a lantern'

// Tailwind's preflight strips list markers, so a plain entry opening with a year lost it.
function expectListMarkers(root: ParentNode) {
  const ol = root.querySelector('ol')
  const ul = root.querySelector('ul')
  expect(ol).not.toBeNull()
  expect(ul).not.toBeNull()
  expect(getComputedStyle(ol!).listStyleType).toBe('decimal')
  expect(getComputedStyle(ul!).listStyleType).toBe('disc')
  expect(parseFloat(getComputedStyle(ol!).paddingLeft)).toBeGreaterThan(0)
  expect(parseFloat(getComputedStyle(ul!).paddingLeft)).toBeGreaterThan(0)
}

export const PlainListsShowMarkers: StoryT = {
  ...wrap,
  args: { ...baseProps, kind: 'ai_reply', content: LIST_CONTENT, meta: aiMeta },
  play: async ({ canvasElement }) => {
    const island = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>('.narrative-html')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expectListMarkers(island)
  },
}

export const RichListsShowMarkers: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: `<style>@keyframes x { to { opacity: 1 } }</style>\n\n${LIST_CONTENT}`,
    meta: aiMeta,
  },
  play: async ({ canvasElement }) => {
    const root = await waitFor(() => {
      const host = Array.from(canvasElement.querySelectorAll('div')).find(
        (div) => div.shadowRoot?.querySelector('ol') != null,
      )
      expect(host).toBeDefined()
      return host!.shadowRoot!
    })
    expectListMarkers(root)
  },
}

export const XssSanitizationAllowlist: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    // No <script> here: a script tag has no RNRH element model, so it flips
    // the entry to the rich path (shadow root) — RichXssSanitization covers
    // that. An onerror-bearing <img> keeps the entry on the plain path.
    content: 'Safe text. <img src=x onerror="window.__xss = true">',
    meta: aiMeta,
  },
  play: async () => {
    // window.__xss is only ever set by the payload's onerror executing —
    // its absence is the sanitization assertion.
    expect((globalThis as { __xss?: boolean }).__xss).toBeUndefined()
    await waitFor(() => expect(screen.getByText(/Safe text\./)).toBeInTheDocument())
  },
}

export const RichXssSanitization: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content:
      'Safe rich text. <style>@keyframes x { to { opacity: 0.5 } }</style><script>window.__xssRich = true</script><img src=x onerror="window.__xssRich = true">',
    meta: aiMeta,
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = Array.from(canvasElement.querySelectorAll('div')).find(
        (div) => div.shadowRoot != null,
      )
      expect(host).toBeDefined()
      expect(host!.shadowRoot!.innerHTML).toContain('Safe rich text.')
    })
    expect((globalThis as { __xssRich?: boolean }).__xssRich).toBeUndefined()
  },
}

/**
 * Desktop / tablet fork: the card anchors the edit form itself, and Cancel
 * closes it without reporting. Runs at the 1200 px default viewport, so
 * `onRequestEditTime` must stay untouched even though it is supplied.
 */
export const EditableWorldTimeFooter: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    onRequestEditTime: fn(),
  },
  play: async ({ args, canvasElement }) => {
    // No break passed, so nothing may claim the indicator's role.
    expect(canvasElement.querySelector('[role="img"]')).toBeNull()
    expectLabelIsOwnTextNode()

    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())
    expect(args.onRequestEditTime).not.toHaveBeenCalled()
    // 36rem: the override must beat the primitive's own `sm:` cap.
    expect(screen.getByRole('dialog', { name: 'Edit time' }).getBoundingClientRect().width).toBe(
      576,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(args.onEditTime).not.toHaveBeenCalled()
  },
}

/**
 * Phone fork. Both handlers are supplied, so `tier === 'phone'` is the only
 * path that reaches `onRequestEditTime` — the viewport global is what proves
 * it, and Storybook's vitest addon applies it before the story runs.
 */
export const WorldTimeEditRequestsHostOverlayOnPhone: StoryT = {
  ...wrap,
  globals: { viewport: { value: 'mobile1' } },
  args: {
    ...baseProps,
    tier: 'phone',
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    onRequestEditTime: fn(),
  },
  play: async ({ args }) => {
    expectLabelIsOwnTextNode()
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(args.onRequestEditTime).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(args.onEditTime).not.toHaveBeenCalled()
  },
}

/**
 * Pins the fallback as contract, not accident: a host that supplies only an
 * inline editor gets the inline editor at every tier, phone included. The dev
 * screen and these stories are exactly such hosts, so this is not a misuse to
 * warn about — only a host that omits `onEditTime` asks for the native Sheet.
 */
export const WorldTimeInlineEditorOnPhone: StoryT = {
  ...wrap,
  globals: { viewport: { value: 'mobile1' } },
  args: {
    ...baseProps,
    tier: 'phone',
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())

    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45'))

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledWith(105))
  },
}

/** Editing the seed value and saving reports cumulative seconds, then closes. */
export const WorldTimeEditSaveReportsSeconds: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())

    // Re-query after each step: FormRow re-picks its layout one frame after the
    // dialog opens, which swaps the branch and detaches the earlier node.
    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45'))

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    // 00:01:45 past the origin.
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledWith(105))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  },
}

/**
 * A host that reports the write failed keeps the overlay open on the typed
 * tuple, so the edit is not lost to a retype — the phone Sheet and the reader's
 * other edit flows behave the same way. Only `true` closes it; a rejected
 * promise is caught and reported rather than closing on a write that failed.
 */
export const WorldTimeEditKeepsOverlayOpenOnFailure: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => false),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())

    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45'))

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledWith(105))

    // Still open, still holding what was typed, and the failure is explained
    // in the same realm that owns the editor.
    expect(screen.getByRole('dialog', { name: 'Edit time' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45')
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't update the entry's time.")
  },
}

/**
 * A rejecting host must not wedge Save. On native the card runs inside the
 * expo-dom WebView, where a bridge-level failure rejects outside the host's own
 * try/catch and no global handler exists — uncaught, the overlay would sit there
 * doing nothing on every retry.
 */
export const WorldTimeEditSurvivesARejectedWrite: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => {
      throw new Error('bridge closed')
    }),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())

    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45'))

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledWith(105))

    // A WebView-local error stays visible beside the form; a document-local
    // toast queue has no mounted consumer in the native reader.
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't update the entry's time."),
    )

    // Overlay survives with the typed tuple, and Save still works on a retry.
    expect(screen.getByRole('dialog', { name: 'Edit time' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledTimes(2))
  },
}

const pendingWorldTimeSave: { finish?: (ok: boolean) => void } = {}

/** A submitted editor cannot be dismissed and replaced before its save settles. */
export const WorldTimeEditLocksWhileSaving: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(
      () =>
        new Promise<boolean>((resolve) => {
          pendingWorldTimeSave.finish = resolve
        }),
    ),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())

    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(args.onEditTime).toHaveBeenCalledWith(105))

    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Edit time' })).toBeVisible()

    pendingWorldTimeSave.finish?.(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  },
}

const guard = () => screen.getByRole('alertdialog', { name: 'Unsaved changes' })
const guardButton = (name: string) => within(guard()).getByRole('button', { name })
const noGuard = () => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

/** An edited overlay holds against Esc and a click outside: the unsaved-changes guard asks. */
export const WorldTimeEditGuardsUnsavedInput: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, ...editableTimeProps, onEditTime: fn(async () => true) },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toBeVisible())
    await userEvent.clear(screen.getByRole('textbox', { name: 'Second' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Second' }), '45')

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(guard()).toBeVisible())
    await userEvent.click(guardButton('Cancel'))
    await waitFor(noGuard)
    expect(screen.getByRole('dialog', { name: 'Edit time' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveValue('45')

    // A real click outside lands on the Dialog's scrim; Radix leaves the body inert under it.
    const outside = document.elementFromPoint(4, 4) as HTMLElement
    expect(screen.getByRole('dialog', { name: 'Edit time' }).contains(outside)).toBe(false)
    await userEvent.pointer({
      keys: '[MouseLeft]',
      target: outside,
      coords: { clientX: 4, clientY: 4 },
    })
    await waitFor(() => expect(guard()).toBeVisible())
    await userEvent.click(guardButton('Discard'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    noGuard()
    expect(args.onEditTime).not.toHaveBeenCalled()
  },
}

/**
 * Tier-independent half of the fork: with no `onEditTime` to land a save on,
 * the card refuses to host the overlay at any width, because a Dialog Save
 * would have nowhere to report and would discard the edit silently.
 */
export const WorldTimeEditRequestsHostOverlay: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onRequestEditTime: fn(),
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(args.onRequestEditTime).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  },
}

/** The break shows as a footer indicator and again as a banner inside the form. */
export const WorldTimeMonotonicityIndicator: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    worldTimeMonotonicityBreak: { previousLabel: 'Day 12 · 14:33' },
  },
  play: async () => {
    const indicator = screen.getByLabelText('Earlier than previous entry (Day 12 · 14:33)')
    await expect(indicator).toBeVisible()
    // Canon requires hovering the indicator to surface the same string without
    // opening the overlay (patterns/entry-card.md → Click-to-edit).
    expect(indicator.parentElement).toHaveAttribute(
      'title',
      'Earlier than previous entry (Day 12 · 14:33)',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() =>
      expect(screen.getByText(/Earlier than previous entry \(Day 12 · 14:33\)/)).toBeVisible(),
    )
  },
}

/** In-flight gate: `disabled` makes the footer inert, no pointer-events juggling. */
export const WorldTimeFooterInertWhileDisabled: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    onRequestEditTime: fn(),
    disabled: true,
    disabledReason: 'Generating…',
  },
  play: async () => {
    expect(screen.queryByRole('button', { name: 'Edit time' })).not.toBeInTheDocument()
    await expect(screen.getByText('Day 12 · 14:33')).toBeVisible()
  },
}

/** An entry already open for content editing offers no second edit affordance. */
export const WorldTimeFooterInertWhileEditing: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
    onRequestEditTime: fn(),
    editing: true,
    onContentChange: fn(),
    onCommitEdit: fn(),
    onCancelEdit: fn(),
  },
  play: async () => {
    expect(screen.queryByRole('button', { name: 'Edit time' })).not.toBeInTheDocument()
    await expect(screen.getByText('Day 12 · 14:33')).toBeVisible()
  },
}

/**
 * A generation starting while the dialog is open drops the edit affordance and
 * unmounts the overlay. It must not come back on its own when generation ends:
 * the open flag lives inside the dialog subtree so it dies with it. Driven
 * through a harness rather than args because the resurrection only shows across
 * a `disabled` round-trip, and the setter is called directly because a modal
 * aria-hides every control outside itself.
 */
let setStoryBlocked: ((blocked: boolean) => void) | null = null

function ResurrectHarness(args: EntryCardProps) {
  const [blocked, setBlocked] = useState(false)
  useEffect(() => {
    setStoryBlocked = setBlocked
    return () => {
      setStoryBlocked = null
    }
  }, [])
  return <EntryCard {...args} disabled={blocked} />
}

export const WorldTimeEditDoesNotResurrectAfterGeneration: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...editableTimeProps,
    onEditTime: fn(async () => true),
  },
  render: (args) => <ResurrectHarness {...args} />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit time' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit time' })).toBeVisible())

    setStoryBlocked?.(true)
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit time' })).not.toBeInTheDocument(),
    )

    setStoryBlocked?.(false)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit time' })).toBeVisible())
    expect(screen.queryByRole('dialog', { name: 'Edit time' })).not.toBeInTheDocument()
  },
}

// --- World-state panel -------------------------------------------------------

const CHAR_A = 'char_00000000-0000-4000-8000-0000000000a1'
const CHAR_B = 'char_00000000-0000-4000-8000-0000000000b2'
const ITEM_A = 'item_00000000-0000-4000-8000-0000000000c3'
const LOC_A = 'loc_00000000-0000-4000-8000-0000000000d4'
const LOC_B = 'loc_00000000-0000-4000-8000-0000000000e5'
const GONE = 'char_00000000-0000-4000-8000-0000000000f6'

// The resolution pool covers every id the panel may mention — a transfer's
// counterparty and a rejected location sit outside the scene.
const entityNames = [
  { id: CHAR_A, name: 'Aria' },
  { id: CHAR_B, name: 'Corin' },
  { id: ITEM_A, name: 'Sword of Dawn' },
  { id: LOC_A, name: 'Ashfen Marshes' },
  { id: LOC_B, name: 'Eldrin Keep' },
]

const sceneOptions = {
  characters: [
    { id: CHAR_A, name: 'Aria' },
    { id: CHAR_B, name: 'Corin' },
  ],
  items: [{ id: ITEM_A, name: 'Sword of Dawn' }],
  locations: [
    { id: LOC_A, name: 'Ashfen Marshes' },
    { id: LOC_B, name: 'Eldrin Keep' },
  ],
}

const reportedProps = {
  sceneEntities: [CHAR_A, CHAR_B],
  currentLocationId: LOC_A,
  entityNames,
  summary: 'Aria pushed into the marshes and met an exiled noble.',
  retrievalQueries: ["House Eldrin's history and its sigil", 'exiled nobility of the marshes'],
  stateReport: {
    layer: 'piggyback_tagged_block' as const,
    sceneEntities: [CHAR_A, CHAR_B],
    currentLocation: LOC_A,
    worldTimeDelta: 120,
    visualChanges: [
      { id: CHAR_B, type: 'attire' as const, text: 'cloak now muddied to the waist' },
    ],
    transfers: {
      items: [{ id: ITEM_A, slot: 'inventory' as const, to: CHAR_A, from: CHAR_B }],
      stackables: [{ key: 'gold', amount: 50, to: CHAR_A, from: CHAR_B }],
    },
  },
} satisfies Partial<EntryCardProps>

// Either toggle name: an entry whose state didn't fully apply names that in its label.
async function openPanel() {
  await userEvent.click(screen.getByRole('button', { name: /^Show state/ }))
  await waitFor(() => expect(screen.getByText('World state block')).toBeVisible())
}

// entry-card.md → State problems: the toggle is alert exactly when part of the state didn't apply.
const UNAPPLIED_TOGGLE = "Hide state — part of it wasn't applied"
const expectToggle = (alert: boolean) =>
  expect(
    screen.getByRole('button', { name: alert ? UNAPPLIED_TOGGLE : 'Hide state' }),
  ).toBeVisible()

export const WorldStateReported: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, ...reportedProps },
  play: async () => {
    await openPanel()
    expect(screen.getByText('piggyback')).toBeVisible()
    expect(screen.getByText('Ashfen Marshes')).toBeVisible()
    expect(screen.getByText('cloak now muddied to the waist')).toBeVisible()
    expect(screen.getByText('120s')).toBeVisible()
    expect(screen.getByText("House Eldrin's history and its sigil")).toBeVisible()
    expect(screen.getByText('exiled nobility of the marshes')).toBeVisible()
    expectToggle(false)
    expect(screen.queryByText('State problems')).not.toBeInTheDocument()
  },
}

const ITEM_LANTERN = 'item_00000000-0000-4000-8000-0000000000c9'

// entry-card.md → Panel anatomy: a condition and a drop (placed or not) sit beside their kin.
export const WorldStateConditionsAndDrops: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    entityNames: [...entityNames, { id: ITEM_LANTERN, name: 'tin lantern' }],
    stateReport: {
      ...reportedProps.stateReport,
      conditions: [{ id: LOC_A, text: 'flooded to the knee since the dyke broke' }],
      transfers: {
        ...reportedProps.stateReport.transfers,
        drops: [
          { id: ITEM_A, from: CHAR_B, at: LOC_A },
          { id: ITEM_LANTERN, at: null },
        ],
      },
    },
  },
  play: async () => {
    await openPanel()
    const visual = screen.getByText('cloak now muddied to the waist')
    const condition = screen.getByText(
      'Condition: Ashfen Marshes — flooded to the knee since the dyke broke',
    )
    const transfer = screen.getByText('Sword of Dawn → Aria (from Corin)')
    const putDown = screen.getByText('Put down: Sword of Dawn at Ashfen Marshes')
    const stackable = screen.getByText('gold ×50 → Aria (from Corin)')
    expect(condition).toBeVisible()
    expect(putDown).toBeVisible()
    expect(screen.getByText('Put down: tin lantern')).toBeVisible()
    expect(visual.compareDocumentPosition(condition)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(condition.compareDocumentPosition(transfer)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(transfer.compareDocumentPosition(putDown)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(putDown.compareDocumentPosition(stackable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  },
}

// A condition alone is a change this turn: the group needs nothing else beside it.
export const WorldStateConditionOnly: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      conditions: [{ id: LOC_A, text: 'flooded to the knee' }],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Changes this turn')).toBeVisible()
    expect(screen.getByText('Condition: Ashfen Marshes — flooded to the knee')).toBeVisible()
  },
}

// entry-card.md → Panel anatomy: a refused condition (unshown row, blank text) isn't a change,
// and State problems lists it.
export const WorldStateRejectedConditions: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      conditions: [
        { id: LOC_B, text: 'burned to the ground', rejected: true },
        { id: LOC_A, text: 'flooded to the knee' },
        { id: ITEM_A, text: ' ', rejected: true },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Condition: Ashfen Marshes — flooded to the knee')).toBeVisible()
    expect(screen.queryByText(/Condition: Eldrin Keep/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Condition: Sword of Dawn/)).not.toBeInTheDocument()
    expect(
      screen.getByText('Condition not applied to Eldrin Keep: burned to the ground'),
    ).toBeVisible()
    expectToggle(true)
  },
}

// A refused condition alone is no change this turn.
export const WorldStateRejectedConditionOnly: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      conditions: [{ id: LOC_B, text: 'burned to the ground', rejected: true }],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.queryByText('Changes this turn')).not.toBeInTheDocument()
    expect(screen.queryByText(/Condition: Eldrin Keep/)).not.toBeInTheDocument()
    expect(screen.getByText('State problems')).toBeVisible()
  },
}

// A drop alone is a change this turn, like a condition alone.
export const WorldStateDropOnly: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      transfers: { items: [], stackables: [], drops: [{ id: ITEM_A, from: CHAR_A, at: LOC_A }] },
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Changes this turn')).toBeVisible()
    expect(screen.getByText('Put down: Sword of Dawn at Ashfen Marshes')).toBeVisible()
  },
}

/** Empty `retrievalQueries` (classifier emitted none) and `undefined` (no metadata) must both
 *  render no group — a labelled group with no rows beneath it is a visible defect. */
export const WorldStateEmptyRetrievalQueries: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, ...reportedProps, retrievalQueries: [] },
  play: async () => {
    await openPanel()
    expect(screen.queryByText('Retrieval asks')).not.toBeInTheDocument()
  },
}

export const WorldStateFallbackRecovered: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      sceneEntities: [CHAR_A],
      failedFields: [{ field: 'transfers', detail: 'content present but no entries' }],
      raw: '<state>\n  <transfers>\n    <item id="i1"',
    },
  },
  play: async () => {
    await openPanel()
    // The whole of the invisible-fallback fix: before the badge, a fallback turn
    // wrote metadata and deltas but touched no content, so it was unobservable.
    expect(screen.getByText('classifier fallback')).toBeVisible()
    // Recovered: the fallback recorded the turn, so the toggle stays plain.
    expect(
      screen.getByText(
        "The narrative's state block failed (transfers); the classifier fallback recorded the turn.",
      ),
    ).toBeVisible()
    expectToggle(false)
  },
}

// The fallback's own call failed after the fold's: nothing recovered the turn.
export const WorldStateFallbackFailed: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      failedFields: [
        { field: 'transfers', detail: 'content present but no entries' },
        { field: 'classifier', detail: 'classifier call failed: provider' },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('State not fully recorded: transfers, classifier.')).toBeVisible()
    expectToggle(true)
  },
}

// entry-card.md → State problems: a wrong-kind ref is named from its row or its create, an
// unknown one as the model wrote it.
export const WorldStateDroppedRefs: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      newLocations: [
        { handle: 'new:docks', name: 'the Docks', description: 'a pier', outcome: 'dropped' },
      ],
      droppedRefs: [
        {
          field: 'sceneEntities',
          ref: 'l2',
          id: LOC_A,
          kind: 'location',
          reason: 'wrong-kind',
          detail: 'l2 names a location',
        },
        {
          field: 'transfers',
          ref: 'new:docks',
          kind: 'location',
          reason: 'wrong-kind',
          detail: 'new:docks names a location',
        },
        { field: 'visualChanges', ref: 'c9', reason: 'unknown', detail: 'c9' },
        { field: 'conditions', reason: 'unreadable', detail: 'not an object' },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(
      screen.getByText("Ashfen Marshes (Location) can't go in the scene, so it was dropped."),
    ).toBeVisible()
    expect(
      screen.getByText("the Docks (Location) can't go in the item moves, so it was dropped."),
    ).toBeVisible()
    expect(
      screen.getByText('An unknown id, c9, was dropped from the visual changes.'),
    ).toBeVisible()
    expect(
      screen.getByText("An entry in the conditions couldn't be read and was dropped."),
    ).toBeVisible()
    expectToggle(true)
  },
}

// entry-card.md → State problems: a disabled row the scene seats is a notice, not a problem.
export const WorldStateSeatedDisabled: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_B,
    entityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      currentLocation: LOC_B,
      seatedDisabled: [LOC_B],
    },
  },
  play: async () => {
    await openPanel()
    expect(
      screen.getByText("Now in the narrator's prompt, though disabled: Eldrin Keep."),
    ).toBeVisible()
    expectToggle(false)
  },
}

export const WorldStateRejectedLocation: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    // apply.ts refused the emitted id (an item, not a location) and inherited the
    // previous location. The flag is what the panel keys on — an emitted id merely
    // unequal to currentLocationId is a user scene edit, not a rejection.
    stateReport: {
      layer: 'piggyback_tagged_block',
      currentLocation: ITEM_A,
      currentLocationRejected: true,
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText(/emitted id was not a location/)).toBeVisible()
    expect(screen.getByText("Location not applied: Sword of Dawn isn't a place.")).toBeVisible()
    expectToggle(true)
  },
}

// A fallback keeps a new item's handle as the rejected location when the item isn't created:
// no row names it, but the turn's own create does.
export const WorldStateRejectedCreateHandle: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      currentLocation: 'new:docks',
      currentLocationRejected: true,
      newItems: [
        { handle: 'new:docks', name: 'the Docks', description: 'a pier', outcome: 'dropped' },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('the Docks')).toBeVisible()
    expect(screen.queryByText('Unknown entity')).not.toBeInTheDocument()
    expect(screen.getByText(/emitted id was not a location/)).toBeVisible()
  },
}

export const WorldStateRejectedUnmatchedHandle: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      currentLocation: 'new:ghost',
      currentLocationRejected: true,
      newItems: [
        { handle: 'new:docks', name: 'the Docks', description: 'a pier', outcome: 'dropped' },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Unknown entity')).toBeVisible()
    expect(screen.queryByText('the Docks')).not.toBeInTheDocument()
  },
}

// The report is immutable provenance while currentLocationId is user-editable, so an
// emitted id unequal to the applied one is the ordinary post-edit state. Labelling it a
// rejection accuses the model of an error the user made deliberately.
export const WorldStateEditedLocation: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    // The user moved the scene here after the turn landed on LOC_A.
    currentLocationId: LOC_B,
    entityNames,
    stateReport: { layer: 'piggyback_tagged_block', currentLocation: LOC_A },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Eldrin Keep')).toBeVisible()
    expect(screen.queryByText(/emitted id was not a location/)).not.toBeInTheDocument()
  },
}

// A positive delta that apply.ts still truncated: the case `worldTimeDelta < 0` could
// never detect, since nothing about the emitted value alone reveals the headroom bound.
export const WorldStateHeadroomClampedDelta: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      worldTimeDelta: 9_000_000,
      worldTimeDeltaApplied: 120,
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText(/clamped to 120s/)).toBeVisible()
  },
}

export const WorldStateClampedDelta: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      worldTimeDelta: -600,
      worldTimeDeltaApplied: 0,
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('-600s')).toBeVisible()
    expect(screen.getByText(/clamped to 0s/)).toBeVisible()
  },
}

export const WorldStateUnknownEntity: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    // stateReport is immutable while entities stay deletable, so a dangling id is
    // permanent. Never a crash, never a bare UUID.
    sceneEntities: [CHAR_A, GONE],
    currentLocationId: null,
    entityNames: [{ id: CHAR_A, name: 'Aria' }],
    stateReport: { layer: 'piggyback_tagged_block', sceneEntities: [CHAR_A, GONE] },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Unknown entity')).toBeVisible()
    expect(screen.queryByText(GONE)).not.toBeInTheDocument()
  },
}

const LOC_NEW = 'loc_00000000-0000-4000-8000-0000000000a7'
const ITEM_NEW = 'item_00000000-0000-4000-8000-0000000000b8'
const LOC_GONE = 'loc_00000000-0000-4000-8000-0000000000f7'

// The created rows were renamed live since the turn; the card names them as they stand.
const createsEntityNames = [
  ...entityNames,
  { id: LOC_NEW, name: 'Smuggler’s Wharf' },
  { id: ITEM_NEW, name: 'iron key' },
]

const createsProps = {
  sceneEntities: [CHAR_A],
  currentLocationId: LOC_NEW,
  entityNames: createsEntityNames,
  stateReport: {
    layer: 'piggyback_tagged_block' as const,
    sceneEntities: [CHAR_A],
    currentLocation: LOC_NEW,
    transfers: {
      items: [{ id: ITEM_NEW, slot: 'inventory' as const, to: CHAR_A }],
      stackables: [{ key: 'gold', amount: 5, to: CHAR_A }],
    },
    newLocations: [
      {
        handle: 'new:docks',
        name: 'the Smuggler’s Docks',
        description: 'a rotting pier below the cliffs',
        parent: LOC_A,
        outcome: 'created' as const,
        id: LOC_NEW,
      },
      // A second create of the same name under the same parent aliases to the first.
      {
        handle: 'new:docks-again',
        name: 'The Smuggler’s Docks',
        description: 'the pier again',
        parent: LOC_A,
        outcome: 'reused' as const,
        id: LOC_NEW,
      },
      // An exact sibling, emitted in the writer's own spelling.
      {
        handle: 'new:keep',
        name: 'eldrin keep',
        description: 'the old keep',
        outcome: 'reused' as const,
        id: LOC_B,
      },
      // A reused row deleted since the turn: the report's name is all there is.
      {
        handle: 'new:tower',
        name: 'the old watchtower',
        description: 'a ruin on the ridge',
        outcome: 'reused' as const,
        id: LOC_GONE,
      },
      {
        handle: 'new:alley',
        name: 'a side alley',
        description: 'passing through',
        outcome: 'dropped' as const,
      },
    ],
    newItems: [
      {
        handle: 'new:key',
        name: 'rusted key',
        description: 'an iron key, flaked with rust',
        outcome: 'created' as const,
        id: ITEM_NEW,
      },
      {
        handle: 'new:bread',
        name: 'stale bread',
        description: 'eaten on the spot',
        outcome: 'dropped' as const,
      },
    ],
  },
} satisfies Partial<EntryCardProps>

// entry-card.md → Panel anatomy: one line per create that landed on a row, none for a dropped one.
export const WorldStateTurnCreates: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, ...createsProps },
  play: async () => {
    await openPanel()
    const newPlace = screen.getByText('New place: Smuggler’s Wharf')
    const matched = screen.getByText('Matched place: Eldrin Keep')
    const newItem = screen.getByText('New item: iron key')
    expect(newPlace).toBeVisible()
    expect(matched).toBeVisible()
    expect(newItem).toBeVisible()
    expect(screen.getByText('Matched place: the old watchtower')).toBeVisible()
    // Created rows are named as they stand, not as the writer first spelled them.
    expect(screen.queryByText('New place: the Smuggler’s Docks')).not.toBeInTheDocument()
    expect(screen.queryByText('New item: rusted key')).not.toBeInTheDocument()
    // The alias landed on the row already listed as new, so adds no line: two matches, not three.
    expect(screen.queryByText('Matched place: Smuggler’s Wharf')).not.toBeInTheDocument()
    expect(screen.getAllByText(/^Matched place:/)).toHaveLength(2)
    // A reused row is named live, not in the spelling the writer emitted.
    expect(screen.queryByText('Matched place: eldrin keep')).not.toBeInTheDocument()
    expect(screen.queryByText(/a side alley/)).not.toBeInTheDocument()
    expect(screen.queryByText(/stale bread/)).not.toBeInTheDocument()
    // Canon's order: stackables, then places, then items.
    const stackable = screen.getByText('gold ×5 → Aria')
    expect(stackable.compareDocumentPosition(newPlace)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(newPlace.compareDocumentPosition(matched)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(matched.compareDocumentPosition(newItem)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  },
}

// A create alone is a change this turn: the group needs no visual change or transfer beside it.
export const WorldStateCreatesOnly: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_NEW,
    entityNames: createsEntityNames,
    stateReport: {
      layer: 'per_turn_classifier',
      currentLocation: LOC_NEW,
      newLocations: [
        {
          handle: 'new:docks',
          name: 'the Smuggler’s Docks',
          description: 'a rotting pier below the cliffs',
          outcome: 'created',
          id: LOC_NEW,
        },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('Changes this turn')).toBeVisible()
    expect(screen.getByText('New place: Smuggler’s Wharf')).toBeVisible()
  },
}

// A created row deleted since the turn names itself from the report, like a reused one.
export const WorldStateCreatedRowsGone: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      newLocations: [
        {
          handle: 'new:docks',
          name: 'the Smuggler’s Docks',
          description: 'a rotting pier below the cliffs',
          outcome: 'created',
          id: LOC_GONE,
        },
      ],
      newItems: [
        {
          handle: 'new:key',
          name: 'rusted key',
          description: 'an iron key, flaked with rust',
          outcome: 'created',
          id: ITEM_NEW,
        },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText('New place: the Smuggler’s Docks')).toBeVisible()
    expect(screen.getByText('New item: rusted key')).toBeVisible()
  },
}

// Every create dropped: nothing changed, so the group stays out rather than render an empty label.
export const WorldStateDroppedCreatesOnly: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    sceneEntities: [CHAR_A],
    currentLocationId: LOC_A,
    entityNames,
    stateReport: {
      layer: 'piggyback_tagged_block',
      newLocations: [
        {
          handle: 'new:alley',
          name: 'a side alley',
          description: 'passing through',
          outcome: 'dropped',
        },
      ],
      newItems: [
        {
          handle: 'new:bread',
          name: 'stale bread',
          description: 'eaten on the spot',
          outcome: 'dropped',
        },
      ],
    },
  },
  play: async () => {
    await openPanel()
    expect(screen.queryByText('Changes this turn')).not.toBeInTheDocument()
    // Positive control: the panel rendered, so the absence above is not an empty render.
    expect(screen.getByText('Ashfen Marshes')).toBeVisible()
  },
}

export const WorldStateLegacyRow: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    meta: aiMeta,
    // Written before the write-path strip: markup still in content, no stateReport.
    content:
      'The blade rasps free of its sheath.\n<state><scene_entities>c1</scene_entities></state>',
    sceneEntities: [CHAR_A],
    currentLocationId: null,
    entityNames,
  },
  play: async () => {
    await openPanel()
    expect(screen.getByText(/<scene_entities>c1<\/scene_entities>/)).toBeVisible()
    // Prose is still stripped for display even though the row was never migrated.
    expect(screen.getByText('The blade rasps free of its sheath.')).toBeVisible()
  },
}

export const WorldStateTailEditable: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: true }) as const),
  },
  play: async () => {
    await openPanel()
    const trigger = screen.getByRole('button', { name: 'Edit scene' })
    await userEvent.click(trigger)
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    expect(screen.getByRole('dialog', { name: 'Edit scene' }).getBoundingClientRect().width).toBe(
      576,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // Closing must hand the keyboard back to the control that opened it.
    expect(document.activeElement).toBe(trigger)
  },
}

// A terminal refusal must say why. The generic "try again" sends the user round a loop
// the action layer will refuse identically every time.
export const WorldStateSaveRefused: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: false, code: 'not-tail-entry' }) as const),
  },
  play: async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Edit scene' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    // An unchanged Save takes the form's cancel route and never reaches onEditScene.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Corin' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(screen.getByText("Only the newest entry's scene can be edited.")).toBeVisible(),
    )
    expect(screen.queryByText('Could not save the scene. Try again.')).not.toBeInTheDocument()
    // The overlay stays open on failure, so the edit is not silently discarded.
    expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible()
  },
}

// The scene editor's copy for a `retired-place` refusal; the stubbed save refuses any change.
export const WorldStateSaveRefusedRetiredPlace: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: false, code: 'retired-place' }) as const),
  },
  play: async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Edit scene' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    await userEvent.click(screen.getByRole('checkbox', { name: 'Corin' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(
        screen.getByText("That place is retired, so the story can't move there."),
      ).toBeVisible(),
    )
  },
}

// A terminal refusal: the generic copy's "Try again" would loop on it.
export const WorldStateSaveRefusedNotALocation: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: false, code: 'not-a-location' }) as const),
  },
  play: async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Edit scene' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    await userEvent.click(screen.getByRole('checkbox', { name: 'Corin' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(
        screen.getByText(
          "That place no longer exists or isn't a place, so the story can't move there.",
        ),
      ).toBeVisible(),
    )
    expect(screen.queryByText('Could not save the scene. Try again.')).not.toBeInTheDocument()
  },
}

/** The guard's Save writes the draft, and the guard closes with the overlay it guarded. */
export const WorldStateEditGuardSaves: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: true }) as const),
  },
  play: async ({ args }) => {
    await openPanel()
    const trigger = screen.getByRole('button', { name: 'Edit scene' })
    await userEvent.click(trigger)
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    await userEvent.click(screen.getByRole('checkbox', { name: 'Corin' }))

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(guard()).toBeVisible())
    await userEvent.click(guardButton('Save'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    noGuard()
    expect(args.onEditScene).toHaveBeenCalledWith({
      sceneEntities: [CHAR_A],
      currentLocationId: LOC_A,
    })
    // Two overlays close at once; the keyboard still lands back on the pencil.
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  },
}

// A retryable failure keeps the generic copy, which is accurate for that one case.
export const WorldStateSaveFailed: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: false, code: 'delta-failed' }) as const),
  },
  play: async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Edit scene' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())
    await userEvent.click(screen.getByRole('checkbox', { name: 'Corin' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(screen.getByText('Could not save the scene. Try again.')).toBeVisible(),
    )
  },
}

/**
 * The scene dialog's open flag lives in EntryCard's own body, not in a subtree that
 * unmounts with it, so a `disabled` round-trip is exactly where it can outlive the
 * dialog and bring it back unprompted.
 */
export const WorldStateEditDoesNotResurrectAfterGeneration: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    ...reportedProps,
    sceneOptions,
    onEditScene: fn(async () => ({ ok: true }) as const),
  },
  render: (args) => <ResurrectHarness {...args} />,
  play: async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Edit scene' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeVisible())

    setStoryBlocked?.(true)
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit scene' })).not.toBeInTheDocument(),
    )

    setStoryBlocked?.(false)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit scene' })).toBeVisible())
    expect(screen.queryByRole('dialog', { name: 'Edit scene' })).not.toBeInTheDocument()
  },
}

export const WorldStateNonTail: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, ...reportedProps },
  play: async () => {
    await openPanel()
    // Absent, not disabled: a control present everywhere but effective only at the
    // tail repeats the failure mode the panel exists to remove.
    expect(screen.queryByRole('button', { name: 'Edit scene' })).not.toBeInTheDocument()
  },
}

export const WorldStateAbsentOnUserAction: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I step into the marshes.',
    sceneEntities: [CHAR_A],
    entityNames,
  },
  play: async () => {
    // A user_action's scene metadata is inherited and identical to the entry above
    // it, so a panel there would render the same facts twice.
    expect(screen.queryByRole('button', { name: 'Show state' })).not.toBeInTheDocument()
  },
}

const HELD_REASON = 'Finish or cancel the edit first.'

/** Edit-mode focus elsewhere holds the whole cluster, each control named by the edit. */
export const HeldByEditFocus: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, held: true, heldReason: HELD_REASON },
  play: async () => {
    const held = await screen.findAllByRole('button', { name: HELD_REASON })
    expect(held).toHaveLength(5)
    for (const button of held) expect(button).toBeDisabled()
  },
}

/** A control its own gate holds keeps the gate's reason; the rest show the edit's. */
export const HeldUnderInterruptibleGate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    disabled: true,
    disabledReason: 'Updating memory…',
    editDisabled: true,
    reversalDisabled: false,
    held: true,
    heldReason: HELD_REASON,
  },
  play: async () => {
    expect(await screen.findAllByRole('button', { name: 'Updating memory…' })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: HELD_REASON })).toHaveLength(2)
  },
}

/** A system entry's Retry waits on the edit; Dismiss doesn't. */
export const SystemRetryHeld: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    content: 'Generation failed: provider returned 503.',
    onRetry: fn(),
    onDismiss: fn(),
    held: true,
    heldReason: HELD_REASON,
  },
  play: async () => {
    expect(await screen.findByRole('button', { name: /Retry/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Dismiss/ })).not.toBeDisabled()
  },
}

// entry-card.md → Token panel.
const SECTIONS = {
  instructions: 1830,
  setup: 420,
  scene: 380,
  places: 610,
  entities: 940,
  lore: 520,
  happenings: 700,
  threads: 210,
  history: 6140,
  output: 110,
  other: 40,
}
const SECTION_SUM = 11_900
const CLASSIFIER_SECTIONS = { instructions: 1450, setup: 90, roster: 640, history: 420, other: 20 }
const tokenMeta = {
  tokens: { prompt: 12_340, completion: 840, reasoning: 1200, cacheRead: 10_980 },
  promptSections: SECTIONS,
}
const showBreakdown = (counts: string) =>
  screen.findByRole('button', { name: t('reader:entryCard.showTokenPanel', { counts }) })
const NARRATIVE_SPOKEN = t('reader:entryCard.tokensSpokenWithReasoning', {
  prompt: 12_340,
  reply: 840,
  reasoning: 1200,
})
const rowLabels = () =>
  [
    'instructions',
    'setup',
    'roster',
    'scene',
    'places',
    'entities',
    'lore',
    'happenings',
    'threads',
    'chapters',
    'history',
    'output',
    'other',
  ] as const

/** The narrative call alone, with the provider's counts and its cache read. */
export const TokenPanelNarrative: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, meta: tokenMeta, replyEstimate: 790 },
  play: async () => {
    const toggle = await showBreakdown(NARRATIVE_SPOKEN)
    expect(toggle).toHaveTextContent(
      t('reader:entryCard.tokensWithReasoning', { prompt: 12_340, reply: 840, reasoning: 1200 }),
    )
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(t('reader:tokenPanel.narrative'))).not.toBeInTheDocument()

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(t('reader:tokenPanel.narrative'))).toBeVisible()
    expect(
      screen.getByText(t('reader:tokenPanel.counts', { prompt: 12_340, reply: 840 })),
    ).toBeVisible()
    expect(
      screen.getByText(t('reader:tokenPanel.fromCache', { n: 10_980, share: 10_980 / 12_340 })),
    ).toBeVisible()
    expect(screen.queryByText(/^Written to cache/)).not.toBeInTheDocument()
    expect(screen.getByText(t('reader:tokenPanel.bySection', { sum: SECTION_SUM }))).toBeVisible()
    expect(screen.queryByText(t('reader:tokenPanel.classifier'))).not.toBeInTheDocument()

    // Vocabulary order, never by size; a section the record lacks has no row.
    const shown = rowLabels().filter(
      (id) => screen.queryByText(t(`reader:tokenPanel.section.${id}`)) !== null,
    )
    expect(shown).toEqual(Object.keys(SECTIONS))
    const labels = shown.map((id) => screen.getByText(t(`reader:tokenPanel.section.${id}`)))
    for (const [above, below] of labels.slice(0, -1).map((l, i) => [l, labels[i + 1]!] as const))
      expect(above.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(t('reader:tokenPanel.count', { n: 6140 }))).toBeVisible()

    await userEvent.click(toggle)
    expect(screen.queryByText(t('reader:tokenPanel.narrative'))).not.toBeInTheDocument()
  },
}

/** The fallback classifier ran too: its own group under its own header; no line sums the two. */
export const TokenPanelWithClassifier: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    meta: {
      ...tokenMeta,
      tokens: { prompt: 9870, completion: 2100, cacheRead: 8700, cacheWrite: 300 },
      classifierCall: {
        tokens: { prompt: 5730, completion: 310 },
        promptSections: CLASSIFIER_SECTIONS,
      },
    },
  },
  play: async () => {
    await userEvent.click(
      await showBreakdown(t('reader:entryCard.tokensSpoken', { prompt: 9870, reply: 2100 })),
    )
    expect(screen.getByText(t('reader:tokenPanel.classifier'))).toBeVisible()
    expect(
      screen.getByText(t('reader:tokenPanel.counts', { prompt: 5730, reply: 310 })),
    ).toBeVisible()
    expect(screen.getByText(t('reader:tokenPanel.writtenToCache', { n: 300 }))).toBeVisible()
    // One cache-read line: the narrative call's. The classifier reported none.
    expect(screen.getAllByText(/^From cache/)).toHaveLength(1)
    expect(screen.getByText(t('reader:tokenPanel.bySection', { sum: 2620 }))).toBeVisible()
    expect(screen.getByText(t('reader:tokenPanel.section.roster'))).toBeVisible()
    expect(
      screen.queryByText(t('reader:tokenPanel.counts', { prompt: 15_600, reply: 2410 })),
    ).not.toBeInTheDocument()
  },
}

/** No provider counts: the sections' sum and the reply's stored estimate, both marked. */
export const TokenPanelNoProviderCounts: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    meta: { promptSections: SECTIONS, reasoningEstimate: 1200 },
    replyEstimate: 840,
  },
  play: async () => {
    const toggle = await showBreakdown(
      t('reader:entryCard.tokensSpokenEstimatedWithReasoning', {
        prompt: SECTION_SUM,
        reply: 840,
        reasoning: 1200,
      }),
    )
    expect(toggle).toHaveTextContent(
      t('reader:entryCard.tokensEstimatedWithReasoning', {
        prompt: SECTION_SUM,
        reply: 840,
        reasoning: 1200,
      }),
    )
    await userEvent.click(toggle)
    expect(
      screen.getByText(t('reader:tokenPanel.countsEstimated', { prompt: SECTION_SUM, reply: 840 })),
    ).toBeVisible()
    expect(screen.queryByText(/^From cache/)).not.toBeInTheDocument()
  },
}

/** A row stored without content_tokens and no provider counts: the prompt's estimate alone, still a toggle. */
export const TokenTextNoReplyFigure: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, meta: { promptSections: SECTIONS } },
  play: async () => {
    const toggle = await showBreakdown(
      t('reader:entryCard.tokensSpokenEstimatedPrompt', { prompt: SECTION_SUM }),
    )
    expect(toggle).toHaveTextContent(
      t('reader:entryCard.tokensEstimatedPrompt', { prompt: SECTION_SUM }),
    )
    await userEvent.click(toggle)
    // The meta line and the narrative group's header read the same estimate.
    expect(
      screen.getAllByText(t('reader:tokenPanel.promptEstimated', { prompt: SECTION_SUM })),
    ).toHaveLength(2)
    expect(screen.getByText(t('reader:tokenPanel.narrative'))).toBeVisible()
  },
}

/** The provider streamed reasoning but sent no count for it: the estimate, marked. */
export const TokenTextReasoningEstimate: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    ...aiEntry,
    meta: { tokens: { prompt: 12_340, completion: 840 }, reasoningEstimate: 1200 },
  },
  play: async () => {
    expect(
      await screen.findByText(
        t('reader:entryCard.tokensWithReasoningEstimate', {
          prompt: 12_340,
          reply: 840,
          reasoning: 1200,
        }),
      ),
    ).toBeVisible()
  },
}

/** An entry written before sections, or a provider count with none: plain text, nothing to open. */
export const TokenTextPlain: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, meta: { tokens: { prompt: 1290, completion: 145 } } },
  play: async () => {
    const text = await screen.findByText(t('reader:entryCard.tokens', { prompt: 1290, reply: 145 }))
    expect(text.closest('[role="button"]')).toBeNull()
    expect(
      screen.queryByRole('button', { name: /Show the token breakdown/ }),
    ).not.toBeInTheDocument()
  },
}

/** At phone width the token text sits under the entry actions, and its panel fits the card. */
export const TokenPanelPhoneWidth: StoryT = {
  decorators: [phoneWidthDecorator],
  args: {
    ...baseProps,
    ...aiEntry,
    tier: 'phone',
    reasoning: 'Lean on restraint, not combat.',
    meta: {
      ...tokenMeta,
      classifierCall: { promptSections: CLASSIFIER_SECTIONS },
    },
  },
  play: async () => {
    const toggle = await showBreakdown(NARRATIVE_SPOKEN)
    const edit = screen.getByRole('button', { name: t('reader:entryCard.editEntry') })
    expect(toggle.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      edit.getBoundingClientRect().bottom,
    )
    await userEvent.click(toggle)
    const frame = screen.getByTestId('phone-frame')
    expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth)
    expect(screen.getByText(t('reader:tokenPanel.promptEstimated', { prompt: 2620 }))).toBeVisible()
  },
}

/** entry-card.md → System entry: a window refusal lists the refused prompt above its detail. */
export const SystemWindowRefusalSections: StoryT = {
  ...wrap,
  args: {
    kind: 'system',
    tier: 'desktop',
    content: 'This prompt is about 41,000 tokens; the context window is 32,768.',
    detail: 'prompt over the context window (check): estimate 41000 tokens, window 32768',
    promptSections: SECTIONS,
    onRetry: fn(),
    onDismiss: fn(),
  },
  play: async () => {
    expect(screen.queryByText(t('reader:tokenPanel.section.history'))).not.toBeInTheDocument()
    await userEvent.click(
      await screen.findByRole('button', { name: t('reader:systemEntry.details') }),
    )
    const history = screen.getByText(t('reader:tokenPanel.section.history'))
    const detail = screen.getByText(/prompt over the context window/)
    expect(history).toBeVisible()
    expect(history.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

const CLOSE_HERE = t('reader:entryCard.closeChapterHere')

/** entry-card.md → Action cluster: Close chapter here sits between flip era and delete. */
export const CloseChapterHereBeforeDelete: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry, onCloseChapterHere: fn() },
  play: async ({ args }) => {
    const closeHere = await screen.findByRole('button', { name: CLOSE_HERE })
    const flipEra = screen.getByRole('button', { name: t('reader:entryCard.flipEra') })
    const remove = screen.getByRole('button', { name: t('reader:entryCard.deleteEntry') })
    expect(
      flipEra.compareDocumentPosition(closeHere) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      closeHere.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await userEvent.click(closeHere)
    await waitFor(() => expect(args.onCloseChapterHere).toHaveBeenCalledTimes(1))
  },
}

/** No handler, no action, on the reply that would otherwise carry it. */
export const CloseChapterHereNeedsAHandler: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry },
  play: async () => {
    await screen.findByRole('button', { name: t('reader:entryCard.deleteEntry') })
    expect(screen.queryByRole('button', { name: CLOSE_HERE })).toBeNull()
  },
}

/** C10 lives in the host's table: the card renders the action for any kind it is handed. */
export const CloseChapterHereHasNoKindTest: StoryT = {
  ...wrap,
  args: {
    ...baseProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
    onCloseChapterHere: fn(),
  },
  play: async () => {
    await expect(await screen.findByRole('button', { name: CLOSE_HERE })).toBeVisible()
  },
}

const CLOSE_GATE = 'Generation is in flight. Cancel to edit.'

/** Gated as branch is: a run in flight disables it, and it takes the gate's reason as its name. */
export const CloseChapterHereGated: StoryT = {
  ...wrap,
  args: {
    kind: 'ai_reply',
    content: aiEntry.content,
    meta: aiMeta,
    tier: 'desktop',
    onCloseChapterHere: fn(),
    disabled: true,
    disabledReason: CLOSE_GATE,
  },
  play: async () => {
    // Its card's only cluster action, so the one control named by the reason is it.
    const gated = await screen.findByRole('button', { name: CLOSE_GATE })
    expect(gated).toBeDisabled()
    expect(screen.queryByRole('button', { name: CLOSE_HERE })).toBeNull()
  },
}

/** An editor open on another entry holds it, with the held reason. */
export const CloseChapterHereHeld: StoryT = {
  ...wrap,
  args: {
    kind: 'ai_reply',
    content: aiEntry.content,
    meta: aiMeta,
    tier: 'desktop',
    onCloseChapterHere: fn(),
    held: true,
    heldReason: t('reader:editFocus.held'),
  },
  play: async () => {
    const held = await screen.findByRole('button', { name: t('reader:editFocus.held') })
    expect(held).toBeDisabled()
  },
}

const GLYPHS = { regenerate: RotateCw, flipEra: CalendarClock, retry: RefreshCw } as const

function GlyphReference({ children }: { children: ReactElement }) {
  return (
    <View className="gap-4">
      {children}
      {(Object.keys(GLYPHS) as (keyof typeof GLYPHS)[]).map((glyph) => (
        <View key={glyph} testID={`glyph-${glyph}`}>
          <Icon as={GLYPHS[glyph]} size="sm" />
        </View>
      ))}
    </View>
  )
}

// lucide's native build puts no name in the DOM, so a glyph is told by the paths it draws.
const drawnIn = (el: Element) =>
  Array.from(el.querySelectorAll('svg path')).map((path) => path.getAttribute('d'))
function expectGlyph(name: string | RegExp, glyph: keyof typeof GLYPHS) {
  const drawn = drawnIn(screen.getByRole('button', { name }))
  expect(drawn.length).toBeGreaterThan(0)
  expect(drawn).toEqual(drawnIn(screen.getByTestId(`glyph-${glyph}`)))
}

/** iconography.md → Per-entry actions: ↻ is one arrow round, and flip era a calendar's clock. */
export const ClusterGlyphs: StoryT = {
  args: { ...baseProps, ...aiEntry },
  render: (args) => (
    <GlyphReference>
      <EntryCard {...args} />
    </GlyphReference>
  ),
  play: async () => {
    await screen.findByRole('button', { name: t('reader:entryCard.regenerate') })
    expectGlyph(t('reader:entryCard.regenerate'), 'regenerate')
    expectGlyph(t('reader:entryCard.flipEra'), 'flipEra')
  },
}

/** `Save & regenerate` takes ↻'s glyph; a system entry's `Retry` runs failed work again instead. */
export const RegenerateAndRetryGlyphs: StoryT = {
  args: { ...EditModeWithRegen.args },
  render: (args) => (
    <GlyphReference>
      <View className="gap-4">
        <EntryCard {...args} />
        <EntryCard kind="system" tier="desktop" content={SYSTEM_CONTENT} onRetry={fn()} />
      </View>
    </GlyphReference>
  ),
  play: async () => {
    await screen.findByRole('button', { name: /Save & regenerate/ })
    expectGlyph(/Save & regenerate/, 'regenerate')
    expectGlyph(/Retry/, 'retry')
  },
}

const PHONE_390 = {
  parameters: {
    layout: 'fullscreen',
  },
  // Comfortable's 28 px actions make the widest cluster.
  globals: { viewport: { value: 'phone390' }, density: 'comfortable' },
  decorators: [
    (Story: () => ReactElement) => (
      <View style={{ padding: 16 }}>
        <Story />
      </View>
    ),
  ],
} satisfies Partial<StoryT>

const TOKEN_LINE = t('reader:entryCard.tokensWithReasoning', {
  prompt: 1840,
  reply: 312,
  reasoning: 87,
})

async function expectHeadClearsCluster() {
  expect(await screen.findByRole('button', { name: CLOSE_HERE })).toBeVisible()
  const edit = screen.getByRole('button', { name: t('reader:entryCard.editEntry') })
  // The density and the viewport took: smaller actions would pass for the wrong reason.
  await waitFor(() => expect(edit.getBoundingClientRect().width).toBe(28))
  expect(window.innerWidth).toBe(390)
  const cluster = edit.getBoundingClientRect()
  const globe = screen.getByRole('button', { name: t('reader:entryCard.showState') })
  expect(globe.getBoundingClientRect().right).toBeLessThanOrEqual(cluster.left)
  expect(screen.getByText(TOKEN_LINE).getBoundingClientRect().top).toBeGreaterThanOrEqual(
    cluster.bottom,
  )
}

/** The reader's open-region reply: edit, regenerate, Close chapter here, delete. */
export const CloseChapterHerePhoneClearsHead: StoryT = {
  ...PHONE_390,
  args: {
    ...aiEntry,
    tier: 'phone',
    worldTimeLabel: baseProps.worldTimeLabel,
    onEdit: fn(),
    onRegen: fn(),
    onCloseChapterHere: fn(),
    onDelete: fn(),
  },
  play: expectHeadClearsCluster,
}

/** All six actions: the count's line starts under them. */
export const SixActionsPhoneClearHead: StoryT = {
  ...PHONE_390,
  args: { ...baseProps, ...aiEntry, tier: 'phone', onCloseChapterHere: fn() },
  play: expectHeadClearsCluster,
}

/** Five actions, with flip era left out. */
export const FiveActionsPhoneClearHead: StoryT = {
  ...PHONE_390,
  args: { ...baseProps, ...aiEntry, tier: 'phone', onFlipEra: undefined, onCloseChapterHere: fn() },
  play: async () => {
    expect(screen.queryByRole('button', { name: t('reader:entryCard.flipEra') })).toBeNull()
    await expectHeadClearsCluster()
  },
}

/**
 * The clearance grows with the actions, through the seven a reply can show. The tier keeps the
 * count beside the icons, and the width makes it need the room.
 */
export const HeadClearanceFollowsTheActionCount: StoryT = {
  ...PHONE_390,
  render: () => (
    <View className="gap-4">
      {[4, 5, 6, 7].map((actions) => (
        <View key={actions} testID={`actions-${actions}`}>
          <EntryCard
            {...baseProps}
            {...aiEntry}
            tier="tablet"
            onFlipEra={actions >= 6 ? fn() : undefined}
            onOpenProbe={actions === 7 ? fn() : undefined}
            onCloseChapterHere={actions >= 5 ? fn() : undefined}
          />
        </View>
      ))}
    </View>
  ),
  play: async () => {
    for (const actions of [4, 5, 6, 7]) {
      const card = within(await screen.findByTestId(`actions-${actions}`))
      const edit = card.getByRole('button', { name: t('reader:entryCard.editEntry') })
      await waitFor(() => expect(edit.getBoundingClientRect().width).toBe(28))
      // The globe is the card's one other button.
      expect(card.getAllByRole('button')).toHaveLength(actions + 1)
      expect(card.getByText(TOKEN_LINE).getBoundingClientRect().right).toBeLessThanOrEqual(
        edit.getBoundingClientRect().left,
      )
    }
  },
}

const OPEN_PROBE = t('reader:entryCard.openProbe')

// Without flip era, which the reader never passes.
const probeProps = { ...baseProps, onFlipEra: undefined, onOpenProbe: fn() }

function expectInOrder(...names: string[]) {
  const buttons = names.map((name) => screen.getByRole('button', { name }))
  buttons.slice(1).forEach((button, i) => {
    expect(
      buttons[i]!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
}

/** entry-card.md → Action cluster: the probe sits between branch and Close chapter here. */
export const OpenProbeBetweenBranchAndCloseHere: StoryT = {
  ...wrap,
  args: { ...probeProps, ...aiEntry, onCloseChapterHere: fn() },
  play: async ({ args }) => {
    const probe = await screen.findByRole('button', { name: OPEN_PROBE })
    expectInOrder(
      t('reader:entryCard.branchFromHere'),
      OPEN_PROBE,
      CLOSE_HERE,
      t('reader:entryCard.deleteEntry'),
    )
    await userEvent.click(probe)
    await waitFor(() => expect(args.onOpenProbe).toHaveBeenCalledTimes(1))
  },
}

/** On a user action, which has no branch and no Close chapter here, it sits before delete. */
export const OpenProbeBeforeDeleteOnAUserAction: StoryT = {
  ...wrap,
  args: {
    ...probeProps,
    kind: 'user_action',
    content: 'I draw my sword and step toward the figure in the doorway.',
  },
  play: async () => {
    await expect(await screen.findByRole('button', { name: OPEN_PROBE })).toBeVisible()
    expectInOrder(t('reader:entryCard.editEntry'), OPEN_PROBE, t('reader:entryCard.deleteEntry'))
  },
}

const PROBED_KINDS = ['user_action', 'ai_reply'] as const
const UNPROBED_KINDS = ['opening', 'system', 'streaming'] as const

/** The opening answers no turn, and a system or a streaming card has no cluster to put it in. */
export const OpenProbeOnlyOnATurn: StoryT = {
  parameters: { layout: 'padded' },
  render: () => (
    <View className="flex-col gap-4" style={{ maxWidth: 700 }}>
      {[...PROBED_KINDS, ...UNPROBED_KINDS].map((kind) => (
        <View key={kind} testID={`probe-${kind}`}>
          <EntryCard
            tier="desktop"
            kind={kind}
            content={`The card of a ${kind} entry.`}
            streamingPhase={kind === 'streaming' ? 'reply' : undefined}
            onEdit={() => {}}
            onOpenProbe={() => {}}
          />
        </View>
      ))}
    </View>
  ),
  play: async () => {
    const card = (kind: string) => within(screen.getByTestId(`probe-${kind}`))
    for (const kind of PROBED_KINDS) {
      await expect(await card(kind).findByRole('button', { name: OPEN_PROBE })).toBeVisible()
    }
    // The opening draws a cluster, so what keeps the action off it is its kind.
    expect(
      card('opening').getByRole('button', { name: t('reader:entryCard.editEntry') }),
    ).toBeVisible()
    for (const kind of UNPROBED_KINDS) {
      expect(card(kind).queryByRole('button', { name: OPEN_PROBE })).not.toBeInTheDocument()
    }
  },
}

/** Hidden, not greyed: the host passes a handler only while the probe is on. */
export const OpenProbeNeedsAHandler: StoryT = {
  ...wrap,
  args: { ...baseProps, ...aiEntry },
  play: async () => {
    await screen.findByRole('button', { name: t('reader:entryCard.deleteEntry') })
    expect(screen.queryByRole('button', { name: OPEN_PROBE })).not.toBeInTheDocument()
  },
}

/** A run holds the rest of the cluster: the probe alone keeps its own name and answers a press. */
export const OpenProbeLiveDuringARun: StoryT = {
  ...wrap,
  args: {
    ...probeProps,
    ...aiEntry,
    onCloseChapterHere: fn(),
    disabled: true,
    disabledReason: CLOSE_GATE,
  },
  play: async ({ args }) => {
    // By its label: held, it would carry the gate's reason as its name and not be found.
    const probe = await screen.findByRole('button', { name: OPEN_PROBE })
    expect(probe).not.toHaveAttribute('aria-disabled', 'true')
    // Edit, regenerate, branch, Close chapter here and delete.
    const gated = screen.getAllByRole('button', { name: CLOSE_GATE })
    expect(gated).toHaveLength(5)
    for (const button of gated) expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(probe)
    await waitFor(() => expect(args.onOpenProbe).toHaveBeenCalledTimes(1))
  },
}

/** An editor open on another entry holds it, by that reason even while a run is live too. */
export const OpenProbeHeldByEditFocus: StoryT = {
  ...wrap,
  args: {
    ...aiEntry,
    tier: 'desktop',
    onOpenProbe: fn(),
    disabled: true,
    disabledReason: CLOSE_GATE,
    held: true,
    heldReason: EDIT_FOCUS_REASON,
  },
  play: async () => {
    // Its card's only cluster action, so the one control named by the reason is it.
    const held = await screen.findByRole('button', { name: EDIT_FOCUS_REASON })
    expect(held).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('button', { name: OPEN_PROBE })).not.toBeInTheDocument()
  },
}

/** The widest reply the reader draws: six actions, the probe among them, clear of the head's text. */
export const OpenProbeSixActionsPhoneClearHead: StoryT = {
  ...PHONE_390,
  args: { ...probeProps, ...aiEntry, tier: 'phone', onCloseChapterHere: fn() },
  play: async () => {
    await expect(await screen.findByRole('button', { name: OPEN_PROBE })).toBeVisible()
    await expectHeadClearsCluster()
  },
}

const READER_SCALE = '--reader-font-scale'
const SCALE_PROSE = 'The warden lowers his gloved hand.'
const SCALE_RICH = 'The beacon pulses over the bay.'
const SCALE_SYSTEM_BODY = 'Generation failed: provider returned 503.'
const SCALE_HELD = 'I raise the lantern toward the gate.'

type ScaledSite =
  | 'plainProse'
  | 'richProse'
  | 'systemBody'
  | 'heldText'
  | 'editTextarea'
  | 'footerLabel'

function scaleCard(testId: string): HTMLElement {
  return screen.getByTestId(testId)
}

function narrativeIsland(card: HTMLElement): HTMLElement {
  const island = card.querySelector<HTMLElement>('.narrative-html')
  if (island == null) throw new Error('no .narrative-html in the card')
  return island
}

async function scaledSites(): Promise<Record<ScaledSite, Element>> {
  const plain = scaleCard('scale-plain')
  const system = scaleCard('scale-system')
  const richProse = await waitFor(() => {
    const paragraph = Array.from(scaleCard('scale-rich').querySelectorAll('div'))
      .flatMap((div) => Array.from(div.shadowRoot?.querySelectorAll('p') ?? []))
      .find((p) => p.textContent?.includes(SCALE_RICH) === true)
    expect(paragraph).toBeDefined()
    return paragraph as HTMLParagraphElement
  })
  return {
    plainProse: narrativeIsland(plain),
    richProse,
    systemBody: narrativeIsland(system),
    heldText: within(system).getByText(SCALE_HELD),
    editTextarea: within(scaleCard('scale-editing')).getByRole('textbox', {
      name: t('reader:entryCard.editContent'),
    }),
    footerLabel: within(plain).getByText(baseProps.worldTimeLabel),
  }
}

// To one decimal: the calc lands on sub-pixel values such as 25.2.
function fontAndLeading(el: Element): [number, number] {
  const round = (value: string) => Math.round(parseFloat(value) * 10) / 10
  const style = getComputedStyle(el)
  return [round(style.fontSize), round(style.lineHeight)]
}

function computedSizes(sites: Record<ScaledSite, Element>): Record<ScaledSite, [number, number]> {
  const entries = Object.entries(sites).map(([name, el]) => [name, fontAndLeading(el)] as const)
  return Object.fromEntries(entries) as Record<ScaledSite, [number, number]>
}

function resetReaderScale() {
  document.documentElement.style.removeProperty(READER_SCALE)
  return () => document.documentElement.style.removeProperty(READER_SCALE)
}

const LONG_COUNTS = { prompt: 10_688, reply: 356, reasoning: 1_284 }
const LONG_COUNT = t('reader:entryCard.tokensWithReasoning', LONG_COUNTS)
// The sections' sum: the estimate's marks make the longest form a count has.
const MARKED_COUNT = t('reader:entryCard.tokensEstimatedWithReasoning', {
  ...LONG_COUNTS,
  prompt: SECTION_SUM,
})
const replyHeadArgs = {
  ...probeProps,
  kind: 'ai_reply',
  content: 'The figure raises a single gloved hand.',
  reasoning: 'Lean on restraint, not combat.',
  onCloseChapterHere: fn(),
  meta: {
    tokens: {
      prompt: LONG_COUNTS.prompt,
      completion: LONG_COUNTS.reply,
      reasoning: LONG_COUNTS.reasoning,
    },
    promptSections: SECTIONS,
  },
} satisfies Partial<EntryCardProps>
const streamingHeadArgs = {
  kind: 'streaming',
  content: replyHeadArgs.content,
  streamingPhase: 'reply',
} satisfies Partial<EntryCardProps>

// One card per moment of a reply: as it streams, committed, its chapter closed, and with no count.
const REPLY_HEADS = {
  streaming: {
    ...streamingHeadArgs,
    reasoning: replyHeadArgs.reasoning,
    streamingTokens: { reply: LONG_COUNTS.reply, reasoning: LONG_COUNTS.reasoning },
  },
  'streaming-no-reasoning': {
    ...streamingHeadArgs,
    streamingTokens: { reply: LONG_COUNTS.reply, reasoning: 0 },
  },
  committed: replyHeadArgs,
  closed: { ...replyHeadArgs, onCloseChapterHere: undefined },
  'plain-count': { ...replyHeadArgs, meta: { tokens: replyHeadArgs.meta.tokens } },
  'marked-count': {
    ...replyHeadArgs,
    meta: { promptSections: SECTIONS, reasoningEstimate: LONG_COUNTS.reasoning },
    replyEstimate: LONG_COUNTS.reply,
  },
  uncounted: { ...replyHeadArgs, meta: undefined },
} satisfies Record<string, Partial<EntryCardProps>>
type ReplyHead = keyof typeof REPLY_HEADS

function ReplyHeads({ tier, width }: { tier: EntryCardProps['tier']; width: number }) {
  return (
    <View style={{ width }}>
      {(Object.keys(REPLY_HEADS) as ReplyHead[]).map((head) => (
        // The reader's own row margins (ROW_FRAME_CLASS).
        <View key={head} testID={`head-${head}`} className="px-7 py-2">
          <EntryCard {...REPLY_HEADS[head]} tier={tier} readerBand={readerBandOf(width)} />
        </View>
      ))}
    </View>
  )
}

const headCard = (head: ReplyHead) => screen.getByTestId(`head-${head}`).firstElementChild!
const headCount = (head: ReplyHead) =>
  within(screen.getByTestId(`head-${head}`)).queryByText(/reasoning\)|→|\d…/)
// From the card's top edge to its text: what must not change under a reader mid-reply.
const headHeights = () =>
  Object.fromEntries(
    (Object.keys(REPLY_HEADS) as ReplyHead[]).map((head) => {
      const card = headCard(head)
      const prose = narrativeIsland(card as HTMLElement)
      return [head, prose.getBoundingClientRect().top - card.getBoundingClientRect().top]
    }),
  )
const cluster = (head: ReplyHead) => {
  const names = [
    t('reader:entryCard.editEntry'),
    t('reader:entryCard.regenerate'),
    t('reader:entryCard.branchFromHere'),
    OPEN_PROBE,
    ...(head === 'closed' ? [] : [CLOSE_HERE]),
    t('reader:entryCard.deleteEntry'),
  ]
  const card = within(headCard(head) as HTMLElement)
  return names.map((name) => card.getByRole('button', { name }))
}

function replyHeadsAt(width: number): StoryT {
  return {
    parameters: { layout: 'fullscreen' },
    // Comfortable's 28 px actions make the widest cluster and the tallest icons' line.
    globals: { density: 'comfortable' },
    beforeEach: resetReaderScale,
    render: () => <ReplyHeads tier="phone" width={width} />,
    play: async () => {
      await waitFor(() => expect(cluster('committed')[0]!.getBoundingClientRect().width).toBe(28))
      expect(headCount('committed')).toHaveTextContent(LONG_COUNT)
      expect(headCount('marked-count')).toHaveTextContent(MARKED_COUNT)
      for (const scale of ['1', '1.4']) {
        document.documentElement.style.setProperty(READER_SCALE, scale)
        for (const head of ['committed', 'closed', 'plain-count', 'marked-count'] as const) {
          const count = headCount(head)!.getBoundingClientRect()
          // Its leading is its size, so 12 px is one line.
          expect(count.height).toBe(12)
          expect(count.right).toBeLessThanOrEqual(headCard(head).getBoundingClientRect().right - 17)
          for (const action of cluster(head))
            expect(count.top).toBeGreaterThanOrEqual(action.getBoundingClientRect().bottom)
        }
        // 53 is the icons' line alone; the count adds 24, and a card without one adds nothing.
        expect(headHeights()).toEqual({
          streaming: 77,
          'streaming-no-reasoning': 77,
          committed: 77,
          closed: 77,
          'plain-count': 77,
          'marked-count': 77,
          uncounted: 53,
        })
      }
    },
  }
}

/** On a phone the count has its own line: one line, clear of six actions, one head height throughout. */
export const PhoneCountHasItsOwnLineAt320 = replyHeadsAt(320)
export const PhoneCountHasItsOwnLineAt360 = replyHeadsAt(360)
export const PhoneCountHasItsOwnLineAt390 = replyHeadsAt(390)

function countBesideTheIcons(tier: 'tablet' | 'desktop'): StoryT {
  return {
    parameters: { layout: 'fullscreen' },
    globals: { density: 'comfortable' },
    render: () => <ReplyHeads tier={tier} width={640} />,
    play: async () => {
      await waitFor(() => expect(cluster('committed')[0]!.getBoundingClientRect().width).toBe(28))
      for (const head of ['committed', 'closed', 'plain-count', 'marked-count'] as const) {
        const count = headCount(head)!.getBoundingClientRect()
        const globe = within(headCard(head) as HTMLElement)
          .getByRole('button', { name: t('reader:entryCard.showState') })
          .getBoundingClientRect()
        expect(count.left - globe.right).toBe(8)
        expect(count.top - globe.top).toBe(8)
        expect(count.height).toBe(12)
      }
      expect(headHeights()).toEqual({
        streaming: 53,
        'streaming-no-reasoning': 53,
        committed: 53,
        closed: 53,
        'plain-count': 53,
        'marked-count': 53,
        uncounted: 53,
      })
    },
  }
}

/** Above phone the count stays beside the icons. */
export const TabletCountSitsBesideTheIcons = countBesideTheIcons('tablet')
export const DesktopCountSitsBesideTheIcons = countBesideTheIcons('desktop')

// The panels a head's toggles open wait for the editor to close, so a toggle would do nothing.
function editingLeavesNoToggles(tier: 'phone' | 'desktop'): StoryT {
  return {
    ...wrap,
    globals: tier === 'phone' ? { viewport: { value: 'phone390' } } : {},
    args: {
      ...replyHeadArgs,
      tier,
      editing: true,
      onContentChange: fn(),
      onCommitEdit: fn(),
      onCancelEdit: fn(),
    },
    play: async () => {
      expect(await screen.findByText(LONG_COUNT)).toBeVisible()
      const names = screen
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent)
      expect(names).toEqual([t('cancel'), t('save')])
    },
  }
}

/** While its text is edited a reply's head has the count as plain text and no toggle. */
export const EditModeHeadHasNoToggles = editingLeavesNoToggles('desktop')
export const EditModeHeadHasNoTogglesOnPhone = editingLeavesNoToggles('phone')

const hitAt = (el: Element, edge: 'top' | 'bottom') => {
  const rect = el.getBoundingClientRect()
  const y = edge === 'top' ? rect.top + 1 : rect.bottom - 1
  return el.contains(document.elementFromPoint(rect.left + rect.width / 2, y))
}

const RICH_BODY = '<style>@keyframes x { to { opacity: 1 } }</style>\n\nThe gate opens.'

/** On its own line the count is still the token panel's toggle, a full tap high, after the icons. */
export const PhoneCountTogglesThePanelUnderIt: StoryT = {
  parameters: { layout: 'fullscreen' },
  globals: { density: 'comfortable' },
  decorators: [phoneWidthDecorator],
  // Rich, whose host paints over whatever an earlier sibling lays under it.
  args: { ...replyHeadArgs, content: RICH_BODY, tier: 'phone' },
  play: async () => {
    const toggle = await showBreakdown(t('reader:entryCard.tokensSpokenWithReasoning', LONG_COUNTS))
    const brain = screen.getByRole('button', { name: t('reader:entryCard.showReasoning') })
    const globe = screen.getByRole('button', { name: t('reader:entryCard.showState') })
    const edit = screen.getByRole('button', { name: t('reader:entryCard.editEntry') })
    await waitFor(() => expect(globe.getBoundingClientRect().height).toBe(28))

    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll('div')).some((div) => div.shadowRoot != null),
      ).toBe(true),
    )

    // docs/ui/foundations/mobile/touch.md: the reader is a web document on native, so no hitSlop.
    expect(toggle.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    // Hit-tested at the edges: it reaches past its line, and takes no strip of the icons above.
    const expectWholeTargets = () => {
      for (const edge of ['top', 'bottom'] as const) {
        expect(hitAt(toggle, edge)).toBe(true)
        expect(hitAt(globe, edge)).toBe(true)
      }
    }
    expectWholeTargets()
    expect(toggle.getBoundingClientRect().left).toBeLessThan(globe.getBoundingClientRect().right)

    brain.focus()
    for (const next of [globe, toggle, edit]) {
      await userEvent.tab()
      expect(next).toHaveFocus()
    }

    const count = screen.getByText(LONG_COUNT)
    const place = count.getBoundingClientRect().top
    await userEvent.click(brain)
    await userEvent.click(globe)
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // Every body opens under the count, in the order it has above phone.
    const tops = [
      count,
      screen.getByText(replyHeadArgs.reasoning),
      screen.getByText(t('reader:entryCard.stateBlock')),
      screen.getByText(t('reader:tokenPanel.narrative')),
    ].map((el) => el.getBoundingClientRect().top)
    expect(tops[0]).toBe(place)
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
    expectWholeTargets()
    await userEvent.click(toggle)
    expect(screen.queryByText(t('reader:tokenPanel.narrative'))).not.toBeInTheDocument()
  },
}

// The locked chrome: the You badge's text and box, and the reply's action cluster.
function chromeBoxes(): [number, number][] {
  const badge = within(scaleCard('scale-user')).getByText(t('reader:entryCard.you'))
  const plain = within(scaleCard('scale-plain'))
  const actions = [
    t('reader:entryCard.editEntry'),
    t('reader:entryCard.regenerate'),
    t('reader:entryCard.branchFromHere'),
    t('reader:entryCard.flipEra'),
    t('reader:entryCard.deleteEntry'),
  ].map((name) => plain.getByRole('button', { name }))
  return [badge, badge.parentElement as HTMLElement, ...actions].map((el) => [
    parseFloat(getComputedStyle(el).fontSize),
    el.getBoundingClientRect().height,
  ])
}

/** Scaled sites follow --reader-font-scale; chrome keeps its size (typography.md → Scope). */
export const ReaderFontScaleOptIn: StoryT = {
  parameters: { layout: 'padded' },
  beforeEach: resetReaderScale,
  render: () => (
    <View className="flex-col gap-4" style={{ width: 600 }}>
      <View testID="scale-user">
        <EntryCard
          {...baseProps}
          kind="user_action"
          content="I lift the lantern toward the warden."
        />
      </View>
      <View testID="scale-plain">
        <EntryCard {...baseProps} kind="ai_reply" content={SCALE_PROSE} meta={aiMeta} />
      </View>
      <View testID="scale-rich">
        <EntryCard
          {...baseProps}
          kind="ai_reply"
          content={`<style>@keyframes x { to { opacity: 1 } }</style>\n\n${SCALE_RICH}`}
          meta={aiMeta}
        />
      </View>
      <View testID="scale-system">
        <EntryCard
          tier="desktop"
          kind="system"
          content={SCALE_SYSTEM_BODY}
          heldText={SCALE_HELD}
          onCopy={fn()}
          onRetry={fn()}
          onDismiss={fn()}
        />
      </View>
      <View testID="scale-editing">
        <EntryCard
          {...baseProps}
          kind="user_action"
          content="I lift the lantern."
          editing
          onContentChange={fn()}
          onCommitEdit={fn()}
          onCancelEdit={fn()}
        />
      </View>
    </View>
  ),
  play: async () => {
    const sites = await scaledSites()

    // No inline value yet: global.css's :root default of 1 applies.
    expect(computedSizes(sites)).toEqual({
      plainProse: [18, 28],
      richProse: [18, 28],
      systemBody: [18, 28],
      heldText: [14, 20],
      editTextarea: [18, 28],
      footerLabel: [12, 16],
    })
    const chromeAtOne = chromeBoxes()
    expect(chromeAtOne[0][0]).toBe(12)

    document.documentElement.style.setProperty(READER_SCALE, '0.85')
    expect(computedSizes(sites)).toEqual({
      plainProse: [15.3, 23.8],
      richProse: [15.3, 23.8],
      systemBody: [15.3, 23.8],
      heldText: [11.9, 17],
      editTextarea: [15.3, 23.8],
      footerLabel: [10.2, 13.6],
    })

    document.documentElement.style.setProperty(READER_SCALE, '1.2')
    expect(computedSizes(sites)).toEqual({
      plainProse: [21.6, 33.6],
      richProse: [21.6, 33.6],
      systemBody: [21.6, 33.6],
      heldText: [16.8, 24],
      editTextarea: [21.6, 33.6],
      footerLabel: [14.4, 19.2],
    })

    document.documentElement.style.setProperty(READER_SCALE, '1.4')
    expect(computedSizes(sites)).toEqual({
      plainProse: [25.2, 39.2],
      richProse: [25.2, 39.2],
      systemBody: [25.2, 39.2],
      heldText: [19.6, 28],
      editTextarea: [25.2, 39.2],
      footerLabel: [16.8, 22.4],
    })
    expect(chromeBoxes()).toEqual(chromeAtOne)
  },
}

const SCALE_HEADING =
  'The beacon on the northern headland flares twice before the whole harbour goes dark'

// A fixed line-height inherited from :host overlaps a wrapping heading's lines.
function expectHeadingLeadingClearsItsSize(heading: Element) {
  const style = getComputedStyle(heading)
  const lineHeight = parseFloat(style.lineHeight)
  expect(Math.round(heading.getBoundingClientRect().height / lineHeight)).toBeGreaterThanOrEqual(2)
  expect(lineHeight).toBeGreaterThanOrEqual(parseFloat(style.fontSize))
}

/** A rich entry's wrapping heading keeps leading of at least its own size; body text keeps canon's. */
export const RichHeadingLeadingFollowsItsSize: StoryT = {
  ...wrap,
  beforeEach: resetReaderScale,
  args: {
    ...baseProps,
    kind: 'ai_reply',
    content: `<style>@keyframes x { to { opacity: 1 } }</style>\n\n# ${SCALE_HEADING}\n\n${SCALE_RICH}`,
    meta: aiMeta,
  },
  play: async ({ canvasElement }) => {
    const root = await waitFor(() => {
      const host = Array.from(canvasElement.querySelectorAll('div')).find(
        (div) => div.shadowRoot?.querySelector('h1') != null,
      )
      expect(host).toBeDefined()
      return host!.shadowRoot!
    })
    const heading = root.querySelector('h1')!
    const body = Array.from(root.querySelectorAll('p')).find(
      (p) => p.textContent?.includes(SCALE_RICH) === true,
    )
    expect(body).toBeDefined()

    expectHeadingLeadingClearsItsSize(heading)
    expect(fontAndLeading(body!)).toEqual([18, 28])

    document.documentElement.style.setProperty(READER_SCALE, '1.4')
    expectHeadingLeadingClearsItsSize(heading)
    expect(fontAndLeading(body!)).toEqual([25.2, 39.2])
  },
}

const SCALE_INLINE_SIZED =
  'The tide turns against the harbour wall and every lantern on the quay gutters at once'

function inlineSized(root: ParentNode): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>('p[style]')).find(
      (p) => p.textContent?.includes(SCALE_INLINE_SIZED) === true,
    ) ?? null
  )
}

// Wrapped, and laid on lines of its own size's ratio, never the body's 28 px.
function expectInlineSizedLeading(el: Element, expected: [number, number]) {
  const [, lineHeight] = fontAndLeading(el)
  expect(Math.round(el.getBoundingClientRect().height / lineHeight)).toBeGreaterThanOrEqual(2)
  expect(fontAndLeading(el)).toEqual(expected)
}

/** Text a reply sizes up inline takes the reading leading as a factor of its own size. */
export const InlineSizedTextLeadingFollowsItsSize: StoryT = {
  parameters: { layout: 'padded' },
  beforeEach: resetReaderScale,
  render: () => (
    <View className="flex-col gap-4" style={{ width: 600 }}>
      <View testID="inline-plain">
        <EntryCard
          {...baseProps}
          kind="ai_reply"
          content={`<p style="font-size:2em">${SCALE_INLINE_SIZED}</p>`}
          meta={aiMeta}
        />
      </View>
      <View testID="inline-rich">
        <EntryCard
          {...baseProps}
          kind="ai_reply"
          content={`<style>@keyframes x { to { opacity: 1 } }</style>\n\n<p style="font-size:2em">${SCALE_INLINE_SIZED}</p>`}
          meta={aiMeta}
        />
      </View>
    </View>
  ),
  play: async () => {
    const plain = inlineSized(narrativeIsland(scaleCard('inline-plain')))
    expect(plain).not.toBeNull()
    const rich = await waitFor(() => {
      const found = Array.from(scaleCard('inline-rich').querySelectorAll('div'))
        .map((div) => (div.shadowRoot == null ? null : inlineSized(div.shadowRoot)))
        .find((p) => p != null)
      expect(found).toBeDefined()
      return found!
    })

    expectInlineSizedLeading(plain!, [36, 56])
    expectInlineSizedLeading(rich, [36, 56])

    document.documentElement.style.setProperty(READER_SCALE, '1.4')
    expectInlineSizedLeading(plain!, [50.4, 78.4])
    expectInlineSizedLeading(rich, [50.4, 78.4])
  },
}
