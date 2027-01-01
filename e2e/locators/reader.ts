import type { Locator, Page } from '@playwright/test'

import { copyPattern, escapeRegExp, t } from '../harness/i18n'

// Reader/composer locators, resolved through the app's own i18n keys
// (docs/testing.md → Selector strategy, Tier 2).

// The monotonicity label interpolates the predecessor's formatted time, which
// no caller knows, so only the lead-in before it can be matched. Cut at a
// sentinel rather than at the punctuation around it, so the key's shape is free
// to change.
const BREAK_SENTINEL = '@@'
const WORLD_TIME_BREAK_LABEL = new RegExp(
  escapeRegExp(
    t('reader:worldTimeEdit.monotonicityBreak', { previousLabel: BREAK_SENTINEL }).split(
      BREAK_SENTINEL,
    )[0],
  ),
)

// A count no story reaches resolves the `other` plural, split at the number into head and tail;
// `one` covers 1 alone, so matches literally. A non-numeric sentinel resolves the `one` copy.
const COUNT_SENTINEL = 987_654_321
const [WORLD_STATE_HEAD, WORLD_STATE_TAIL = ''] = t('reader:rollbackConfirm.worldState', {
  count: COUNT_SENTINEL,
}).split(String(COUNT_SENTINEL))
const WORLD_STATE_OTHER = `•\\s*${escapeRegExp(WORLD_STATE_HEAD)}(\\d+)${escapeRegExp(WORLD_STATE_TAIL)}`
const WORLD_STATE_ONE = `• ${t('reader:rollbackConfirm.worldState', { count: 1 })}`

// `Chapter 1` must not match `Chapter 12`, which a bare substring would. A break's name goes on
// with the time, so it can't be matched exactly.
const chapterLabelPattern = (number: number): RegExp =>
  new RegExp(`^${escapeRegExp(t('chapters:label', { number }))}(?!\\d)`)

function rollbackDialog(page: Page): Locator {
  return page.getByRole('alertdialog').filter({ has: reader.rollbackConfirm(page) })
}

/** The count a world-state line's text reads (`reader.rollbackWorldStateLine`), else null. */
export function worldStateCountOf(text: string): number | null {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line === WORLD_STATE_ONE) return 1
  const match = new RegExp(`^${WORLD_STATE_OTHER}$`).exec(line)
  return match == null ? null : Number(match[1])
}

function regenerateDialog(page: Page): Locator {
  return page.getByRole('alertdialog').filter({ has: reader.regenerateConfirm(page) })
}

// The modal's list of ascending, consecutive chapter numbers, from the keys
// components/reader/chapter-list-label.ts reads: `5`, `5 and 6`, `5–7`.
function chapterListCopy(numbers: readonly number[]): string {
  const first = numbers[0]
  const last = numbers[numbers.length - 1]
  if (first === undefined || last === undefined) throw new Error('a chapter list names no chapter')
  if (numbers.length === 1) return String(first)
  if (numbers.length === 2) {
    return t('reader:rollbackConfirm.chapterPair', { first, second: last })
  }
  return t('reader:rollbackConfirm.chapterSpan', { first, last })
}

export const reader = {
  composer: (page: Page): Locator => page.getByPlaceholder(t('reader:composerPlaceholder')),
  send: (page: Page): Locator => page.getByRole('button', { name: t('reader:send') }),
  // Send while `reason` holds it: on web the reason is the title of the box around the button
  // (reason-tooltip.tsx), so a button found through it is held for that reason.
  sendHeldFor: (page: Page, reason: string): Locator =>
    page
      .getByTestId('composer')
      .getByTitle(reason, { exact: true })
      .getByRole('button', { name: t('reader:send'), exact: true }),
  // Composer-scoped (composer.tsx): a refused Send's or regenerate's toast shows the same copy.
  leadMissingLine: (page: Page): Locator =>
    page.getByTestId('composer').getByText(t('reader:composerLeadMissing'), { exact: true }),
  // Send swaps to Cancel mid-run, and the memory banner's Cancel shares the name, so the
  // composer's box scopes it (docs/testing.md → Tier 3).
  cancel: (page: Page): Locator =>
    page.getByTestId('composer').getByRole('button', { name: t('cancel'), exact: true }),
  // Beside Send while both probe switches are on (deep-check.tsx). A div on web, so a held one is
  // told by `aria-disabled`.
  deep: (page: Page): Locator =>
    page.getByRole('checkbox', { name: t('reader:deep.label'), exact: true }),
  // Ticked and held in one look: two checks could each pass at a different point of the turn.
  deepHeldTicked: (page: Page): Locator =>
    reader.deep(page).and(page.getByRole('checkbox', { checked: true, disabled: true })),

  // Composer mode dropdown (web: Radix Select). The trigger carries the "Mode"
  // label; each option renders the mode label + its hint.
  modeTrigger: (page: Page): Locator =>
    page.getByRole('button', { name: new RegExp(t('reader:composerModeLabel')) }),
  modeOption: (page: Page, mode: 'do' | 'say' | 'think' | 'free'): Locator =>
    page.getByRole('option').filter({ hasText: t(`reader:composerMode.${mode}`) }),

  // Each entry renders in a `data-entry-row` div (components/reader/reader-surface.tsx),
  // a stable DOM scope anchor — no component change needed.
  row: (page: Page, entryId: string): Locator => page.locator(`[data-entry-row="${entryId}"]`),
  // The rows' scroll container (components/reader/reader-surface.tsx).
  scroller: (page: Page): Locator => page.locator('[data-reader-scroller]'),
  // The reader's floating button, inside the document; the Actions menu's entry shows only open.
  jumpToBottom: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:jumpToBottom'), exact: true }),
  // A History row is a button only once its anchor resolved (history-tab-view.tsx): the role is
  // the wait: earlier clicks do nothing. Its name ends in the anchor's entry label (`position`).
  historyEntryLink: (
    page: Page,
    op: 'create' | 'update' | 'delete',
    name: string,
    position: number,
  ): Locator =>
    page.getByRole('button', {
      name: t('history:rowLabelWithEntry', {
        op: t(`history:op.${op}`),
        name,
        entry: t('entryRef', { n: position }),
      }),
      exact: true,
    }),
  editEntry: (page: Page, entryId: string): Locator =>
    reader.row(page, entryId).getByRole('button', { name: t('reader:entryCard.editEntry') }),
  // A gated row control takes the gate's reason as its accessible name (IconAction).
  gatedEntryAction: (page: Page, entryId: string, reason: string): Locator =>
    reader.row(page, entryId).getByRole('button', { name: reason }),
  deleteEntry: (page: Page, entryId: string): Locator =>
    reader.row(page, entryId).getByRole('button', { name: t('reader:entryCard.deleteEntry') }),
  // ⎇ on a reply or the opening while the gate is open; gated, its name is the reason instead.
  branchFrom: (page: Page, entryId: string): Locator =>
    reader
      .row(page, entryId)
      .getByRole('button', { name: t('reader:entryCard.branchFromHere'), exact: true }),
  // Live through a run, so a run's reason is never its name; an editor open on another entry's is.
  openProbe: (row: Locator): Locator =>
    row.getByRole('button', { name: t('reader:entryCard.openProbe'), exact: true }),
  // The cascade confirm's "Discard and regenerate" also matches a substring
  // `name` query for "Regenerate"; the row scope — not exact:true — is what
  // excludes it, since that button portals outside `[data-entry-row]`.
  regenEntry: (page: Page, entryId: string): Locator =>
    reader
      .row(page, entryId)
      .getByRole('button', { name: t('reader:entryCard.regenerate'), exact: true }),
  editTextarea: (page: Page): Locator =>
    page.getByRole('textbox', { name: t('reader:entryCard.editContent') }),
  // Scoped to the entry rows, not the page: since 3.8 the reader hosts a second
  // Save button in the world-time overlay, which portals outside
  // `[data-entry-row]`. exact:true is the other half — "Save & regenerate"
  // renders beside this one on the head turn's user action.
  saveEdit: (page: Page): Locator =>
    page.locator('[data-entry-row]').getByRole('button', { name: t('save'), exact: true }),
  saveAndRegenEdit: (page: Page): Locator =>
    page
      .locator('[data-entry-row]')
      .getByRole('button', { name: t('reader:entryCard.saveAndRegenerate') }),

  // Per-entry world-time footer. Desktop tier hosts the edit form in a centred
  // Dialog; the phone tier bridges out to a native Sheet, which desktop-only
  // E2E never reaches.
  worldTimeFooter: (page: Page, entryId: string): Locator =>
    reader.row(page, entryId).getByRole('button', { name: t('reader:worldTimeEdit.title') }),
  // One node, named by DialogTitle — no `.first()`. The desktop overlay is a
  // modal, so a second one cannot be open to disambiguate against; strict mode
  // catching that is the point.
  worldTimeDialog: (page: Page): Locator =>
    page.getByRole('dialog', { name: t('reader:worldTimeEdit.title') }),
  // Tier names are calendar-authored content (earth-gregorian: Year / Month /
  // Day / Hour / Minute / Second), capitalized for display by TierTupleInput.
  // Numeric only, hence the name: a labelled tier (Month) renders a Select with
  // no aria-label at all, so passing one yields an empty locator, not a wrong
  // element. A union type would pin this to earth-gregorian's tier names.
  worldTimeNumericField: (page: Page, tier: string): Locator =>
    reader.worldTimeDialog(page).getByRole('textbox', { name: tier }),
  worldTimeSave: (page: Page): Locator =>
    reader.worldTimeDialog(page).getByRole('button', { name: t('save') }),
  // Row-scoped: every ai_reply/opening row renders this toggle with the same
  // accessible name, so an unscoped query is ambiguous once more than one exists.
  showState: (page: Page, entryId: string): Locator =>
    reader.row(page, entryId).getByRole('button', { name: t('reader:entryCard.showState') }),
  monotonicityIndicator: (page: Page, entryId: string): Locator =>
    reader.row(page, entryId).getByLabel(WORLD_TIME_BREAK_LABEL),

  // System (failure) entry: its copy and actions. Only copy with no interpolated numbers: `t`
  // here passes no values.
  systemEntryFailure: (
    page: Page,
    failure:
      | 'embed'
      | 'memory'
      | 'memoryNoProfileAssigned'
      | 'memoryHeld'
      | 'replyCutOff.unknown'
      | 'replyCutOff.override.unknown'
      | 'memoryCutOff.unknown',
  ): Locator => page.getByText(t(`reader:systemEntry.failure.${failure}`), { exact: false }),
  // The copy of a turn failure no kind-specific arm claims (describeTurnFailure).
  systemEntryGenericFailure: (page: Page): Locator =>
    page.getByText(t('reader:systemEntry.failureMessage'), { exact: false }),
  // The entry rows scope both: the suggestion strip's and the rail's Retry share the first name, a
  // toast's close button the second.
  retrySystemEntry: (page: Page): Locator =>
    page.locator('[data-entry-row]').getByRole('button', { name: t('reader:systemEntry.retry') }),
  dismissSystemEntry: (page: Page): Locator =>
    page.locator('[data-entry-row]').getByRole('button', { name: t('reader:systemEntry.dismiss') }),
  // The collapsed disclosure a system entry's failure detail sits behind (entry-card-system.tsx).
  // exact:true — once it opens, "Copy details" holds the name as a substring.
  systemEntryDetailsToggle: (page: Page): Locator =>
    page
      .locator('[data-entry-row]')
      .getByRole('button', { name: t('reader:systemEntry.details'), exact: true }),
  // The turn's text a system entry keeps (entry-card-system.tsx): the user's own words, so literal.
  systemEntryHeldText: (page: Page, entryId: string, text: string): Locator =>
    reader.row(page, entryId).getByText(text, { exact: true }),
  copySystemEntryHeldText: (page: Page, entryId: string): Locator =>
    reader
      .row(page, entryId)
      .getByRole('button', { name: t('reader:systemEntry.copyHeldText'), exact: true }),
  switchEmbedderFix: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:systemEntry.switchEmbedder') }),
  // A config-resolver failure's fix row (system-entry-actions.tsx, useConfigFixAction).
  assignProfileFix: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:systemEntry.assignProfile') }),
  // A system entry's fix.
  fixProfile: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:systemEntry.fixProfile') }),
  // Every `Fix profile` reads this on a slot the story overrides (system-entry-actions.tsx).
  fixStoryOverride: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:systemEntry.fixOverride'), exact: true }),
  // A window failure's fix.
  setWindow: (entry: Locator): Locator =>
    entry.getByRole('button', { name: t('reader:systemEntry.setWindow'), exact: true }),
  // A cut-off notice's fix on an ai_reply row: a link, where a system entry's fix is a button.
  cutOffFix: (row: Locator, fix: 'fixProfile' | 'setWindow'): Locator =>
    row.getByRole('link', { name: t(`reader:systemEntry.${fix}`), exact: true }),
  // An ai_reply row's cut-off notice (entry-card.tsx); `limit` fills causes whose copy names it.
  cutOffNotice: (
    page: Page,
    entryId: string,
    cause: 'maxOutput' | 'window' | 'unknown',
    limit?: number,
  ): Locator =>
    reader
      .row(page, entryId)
      .getByText(t(`reader:cutOffNotice.${cause}`, limit === undefined ? undefined : { limit }), {
        exact: false,
      }),

  // Undo / Redo live in the chrome Actions menu's contextual group (chrome.ts opens it), each
  // named by its target once that resolves as the menu opens: a spec passes the sentence it
  // expects (`undoText`), which is the assertion that undo names what it reverses.
  undoRow: (page: Page, label: string): Locator =>
    page.getByRole('option', { name: label, exact: true }),
  redoRow: (page: Page, label: string): Locator =>
    page.getByRole('option', { name: label, exact: true }),
  // Redo whatever it names, for its absence: every Redo sentence opens on the menu's own word.
  anyRedoRow: (page: Page): Locator =>
    page.getByRole('option', { name: new RegExp(`^${escapeRegExp(t('reader:actions.redo'))} `) }),
  // A menu row an open editor holds. Scoped to the menu's options: the other entries' held
  // controls carry the same reason.
  heldMenuRow: (page: Page): Locator =>
    page.getByRole('option').getByTitle(t('reader:editFocus.held'), { exact: true }).first(),
  // The confirm an unseen target opens, `Undo <target>?`, and its Undo.
  undoConfirm: (page: Page, title: string): Locator =>
    page.getByRole('alertdialog').filter({ hasText: title }),
  undoConfirmUndo: (page: Page): Locator =>
    page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('reader:undo.confirm'), exact: true }),

  // Rollback (delete-to-entry) confirm modal.
  rollbackConfirm: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:rollbackConfirm.confirm') }),
  // Its Cancel shares `common:cancel` with the composer's and the memory banner's.
  rollbackCancel: (page: Page): Locator =>
    rollbackDialog(page).getByRole('button', { name: t('cancel'), exact: true }),
  // At any count (rollback-confirm.tsx); a regex sees raw text, including the leading newline.
  rollbackWorldStateLine: (page: Page): Locator =>
    rollbackDialog(page)
      .getByText(new RegExp(`${WORLD_STATE_OTHER}\\s*$`))
      .or(rollbackDialog(page).getByText(WORLD_STATE_ONE, { exact: true })),

  // Each chapter line is omitted when empty; a substring of its raw text, whatever bullet leads it.
  rollbackChapterReopened: (page: Page, number: number): Locator =>
    rollbackDialog(page).getByText(t('reader:rollbackConfirm.chapterReopened', { number }), {
      exact: false,
    }),
  rollbackChaptersRemoved: (page: Page, numbers: readonly number[]): Locator =>
    rollbackDialog(page).getByText(
      t('reader:rollbackConfirm.chaptersRemoved', {
        count: numbers.length,
        list: chapterListCopy(numbers),
      }),
      { exact: false },
    ),

  // Regenerate cascade confirm modal (RollbackConfirmModal variant="regenerate").
  // exact:true — see regenEntry's comment; the copy contains "regenerate" too.
  regenerateConfirm: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:regenerateConfirm.confirm'), exact: true }),

  // The regenerate confirm derives its kind from the counts (rollback-confirm.tsx): the close
  // copy names the chapter that returns, the kept-work copy replaces the body.
  regenerateCloseReturns: (page: Page, number: number): Locator =>
    regenerateDialog(page).getByText(t('reader:regenerateConfirm.closeReturns', { number }), {
      exact: false,
    }),
  regenerateKeptWorkBody: (page: Page, entryNumber: number): Locator =>
    regenerateDialog(page).getByText(t('reader:regenerateConfirm.keptWorkBody', { entryNumber }), {
      exact: false,
    }),

  // Next-turn suggestion strip (components/reader/suggestion-strip.tsx). The
  // chip's accessible name is the interpolated chipLabel ("Category: text"),
  // not the chip prose alone, so the locator takes both parts.
  suggestionChip: (page: Page, category: string, text: string): Locator =>
    page.getByRole('button', { name: t('reader:suggestions.chipLabel', { category, text }) }),
  suggestionRefresh: (page: Page): Locator =>
    page.getByRole('button', { name: t('reader:suggestions.refresh') }),
  // The strip's one ⟳: the body's Generate while it shows no chips and nothing holds it, else
  // the header's refresh (suggestion-strip.tsx, bodyOwnsRefresh).
  suggestionRefreshAny: (page: Page): Locator =>
    reader
      .suggestionRefresh(page)
      .or(page.getByRole('button', { name: t('reader:suggestions.generate'), exact: true })),
  // The body's Generate, held by a run: its wrapper's tooltip gives the gate's reason.
  suggestionGenerateHeldFor: (page: Page, reason: string): Locator =>
    page
      .getByTitle(reason, { exact: true })
      .getByRole('button', { name: t('reader:suggestions.generate'), exact: true }),

  chapterChip: (page: Page, number: number): Locator =>
    page.getByRole('button', { name: t('chapters:label', { number }), exact: true }),
  timeChip: (page: Page): Locator =>
    page.getByRole('group', { name: copyPattern('chapters:time.label', { texts: ['time'] }) }),
  // A closed row's button, found by its title line, so its range line is in the locator's text.
  // The copy's number is wildcarded: a spec names a chapter by title.
  popoverRow: (page: Page, title: string): Locator =>
    page.getByRole('button').filter({
      has: page.getByText(
        copyPattern('chapters:popover.closedRow', { texts: ['number'], fixed: { title } }),
      ),
    }),
  // A break's accessible name is its visible text: the chapter it heads, then the time at close.
  chapterBreak: (page: Page, number: number): Locator =>
    page.getByRole('separator', { name: chapterLabelPattern(number) }),
  // A button only on the reader at tablet/desktop; the progressbar shares the name, not the role.
  chapterProgressHit: (page: Page): Locator =>
    page.getByRole('button', { name: t('chapters:popover.title'), exact: true }),
  // The chapter popover's link to the Chapter Timeline (chapter-popover.tsx).
  popoverManage: (page: Page): Locator =>
    page.getByRole('button', { name: t('chapters:popover.manage'), exact: true }),
  jumpVeil: (page: Page): Locator => page.getByText(t('reader:jumpLoading'), { exact: true }),
}

type UndoPlace = 'menu' | 'title' | 'notice' | 'redoMenu' | 'redoNotice'

/**
 * An undo or redo target's sentence in `place` (reader-composer.md → Undo and redo), through the
 * app's own keys: `entry` takes an entry's position, which reads as History's `entry #n`.
 */
export function undoText(
  place: UndoPlace,
  kind: string,
  params: { entry?: number; number?: number; name?: string; count?: number } = {},
): string {
  const { entry, ...rest } = params
  return t(`reader:undo.${place}.${kind}`, {
    ...rest,
    ...(entry === undefined ? {} : { entry: t('entryRef', { n: entry }) }),
  })
}
