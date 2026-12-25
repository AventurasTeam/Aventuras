import type { Locator, Page } from '@playwright/test'

import { copyPattern, escapeRegExp, knownCopy } from '../harness/i18n'

type HubTab = 'probe' | 'turns' | 'calls' | 'logs' | 'deltas'

// A Select trigger is named by its label, not its value, and rn-primitives' web trigger may
// surface as either role.
function selectTrigger(page: Page, labelKey: string): Locator {
  const name = knownCopy(labelKey)
  return page
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('combobox', { name, exact: true }))
}

// The status slot's label is its state: in flight, the status code, or failed.
function statusLabel(): RegExp {
  const inFlight = escapeRegExp(knownCopy('diagnostics:calls.status.inFlight'))
  const failed = escapeRegExp(knownCopy('diagnostics:calls.status.failed'))
  return new RegExp(`^(?:${inFlight}|\\d{3}|${failed})$`)
}

// Virtualized rows (testing.md → Tier 3). A screen covered on the stack keeps its rows mounted
// under display: none, so only visible ones count.
function hubRows(page: Page, testId: string, text: string | RegExp): Locator {
  return page.getByTestId(testId).filter({ visible: true }).filter({ hasText: text })
}

export const diagnostics = {
  // The desktop strip: a tab is named by its label, then its badge's spoken text.
  tab: (page: Page, id: HubTab): Locator =>
    page.getByRole('tab', {
      name: new RegExp(`^${escapeRegExp(knownCopy(`diagnostics:tabs.${id}`))}`),
    }),

  storyTrigger: (page: Page): Locator => selectTrigger(page, 'diagnostics:selector.story'),
  branchTrigger: (page: Page): Locator => selectTrigger(page, 'diagnostics:selector.branch'),

  callRow: (page: Page, text: string | RegExp): Locator =>
    hubRows(page, 'diagnostics-call-row', text),
  callStatus: (row: Locator): Locator => row.getByRole('img', { name: statusLabel() }),

  logRow: (page: Page, kind: string): Locator => hubRows(page, 'diagnostics-log-row', kind),

  // The row with its footer, which sits outside the row's button (delta-log-row.md → Footer).
  deltaRow: (page: Page, text: string | RegExp): Locator =>
    hubRows(page, 'diagnostics-delta-row', text),
  // A link only while the open story's reader sits beneath the hub on the row's branch.
  deltaEntryLink: (row: Locator): Locator =>
    row.getByRole('link', {
      name: copyPattern('diagnostics:deltas.entryLink', { texts: ['entry'] }),
    }),
  deltaSearch: (page: Page): Locator =>
    page.getByPlaceholder(knownCopy('diagnostics:deltas.search.placeholder'), { exact: true }),
  // A segment Select's options are radios.
  deltaScope: (page: Page, scope: 'branch' | 'all'): Locator =>
    page.getByRole('radio', {
      name: knownCopy(`diagnostics:deltas.filter.scopes.${scope}`),
      exact: true,
    }),
}
