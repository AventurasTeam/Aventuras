import type { Locator, Page } from '@playwright/test'

import { escapeRegExp, t } from '../harness/i18n'

type HubTab = 'probe' | 'turns' | 'calls' | 'logs' | 'deltas'

// A key the locale lacks resolves to itself, so a locator built on it would time out reading as a
// product bug; a hub key renamed in locales/en fails here instead.
function knownCopy(key: string): string {
  const text = t(key)
  if (text === key || text === key.slice(key.indexOf(':') + 1)) {
    throw new Error(`${key} is not in locales/en: no hub control carries that name`)
  }
  return text
}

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
}
