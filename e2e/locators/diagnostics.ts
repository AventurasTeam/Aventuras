import type { Locator, Page } from '@playwright/test'

import { copyPattern, escapeRegExp, knownCopy } from '../harness/i18n'

type HubTab = 'probe' | 'turns' | 'calls' | 'logs' | 'deltas'
type CaptureType = 'entities' | 'lore' | 'happenings' | 'threads' | 'chapters'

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

// What the hub shows of a run's id: six characters after `act_` (components/diagnostics/format.ts).
function shortRunId(actionId: string): string {
  return actionId.replace(/^act_/, '').slice(0, 6)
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

  // The strip's form below desktop; on phone a pushed detail takes it off the screen.
  tabTrigger: (page: Page): Locator => selectTrigger(page, 'diagnostics:tabSelect.label'),
  // The top bar's title over a pushed run.
  pushedRunTitle: (page: Page, actionId: string): Locator =>
    page.getByTestId('diagnostics-hub-title').getByText(shortRunId(actionId)),

  // A row's run chip, named by the whole id. `scope` is the page or one row.
  runChip: (scope: Page | Locator, actionId: string): Locator =>
    scope
      .getByRole('button', {
        name: knownCopy('diagnostics:parts.actionId.label', { id: actionId }),
        exact: true,
      })
      .filter({ visible: true }),
  turnTag: (page: Page, actionId: string): Locator =>
    page.getByText(knownCopy('diagnostics:parts.turnTag.label', { id: shortRunId(actionId) }), {
      exact: true,
    }),
  clearTurnTag: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy('tag.remove'), exact: true }),
  // A call or log row's own trigger, while its body is open below it.
  openTrigger: (row: Locator): Locator => row.getByRole('button', { expanded: true }).first(),

  // The inspector's tree. The hero's last entries have two digits, so no label starts another's.
  turnRow: (page: Page, entryNumber: number): Locator =>
    hubRows(page, 'diagnostics-turn-row', knownCopy('entryRef', { n: entryNumber })),
  runRow: (page: Page, actionId: string): Locator =>
    hubRows(page, 'diagnostics-run-row', shortRunId(actionId)),
  selectedMark: (row: Locator): Locator =>
    row.getByLabel(knownCopy('diagnostics:turns.tree.selected'), { exact: true }),
  outcomeDot: (row: Locator, outcome: 'completed' | 'aborted' | 'failed' | 'inFlight'): Locator =>
    row.getByLabel(knownCopy(`diagnostics:turns.outcomes.${outcome}`), { exact: true }),

  // The last list on screen: the detail pane's, after the tree's, or a log tab's only one.
  paneList: (page: Page): Locator => page.getByRole('list').filter({ visible: true }).last(),
  openInTab: (row: Locator, tab: 'calls' | 'logs' | 'deltas'): Locator =>
    row.getByRole('button', { name: knownCopy(`diagnostics:turns.open.${tab}`), exact: true }),
  // One write, by the op and the target that name its row's button.
  namedDeltaRow: (page: Page, op: 'create' | 'update', target: string): Locator =>
    page
      .getByTestId('diagnostics-delta-row')
      .filter({ visible: true })
      .filter({
        has: page.getByRole('button', {
          name: knownCopy('history:rowLabel', {
            op: knownCopy(`history:op.${op}`),
            name: target,
          }),
          exact: true,
        }),
      }),
  noDeltas: (page: Page): Locator =>
    page.getByText(knownCopy('diagnostics:turns.sections.noDeltas'), { exact: true }),
  // An open bar's label says it is running.
  runningBar: (page: Page): Locator =>
    page
      .getByTestId('gantt-bar')
      .filter({ visible: true })
      .and(
        page.getByLabel(
          copyPattern('diagnostics:turns.gantt.barRunning', { texts: ['phase', 'duration'] }),
        ),
      ),

  // The probe's cards: a card that opens is one button, its entry first in its name. From the start,
  // since the name also holds the action's first words, which can name another entry.
  captureCard: (page: Page, entryNumber: number): Locator =>
    page
      .getByRole('button', {
        name: new RegExp(`^${escapeRegExp(knownCopy('entryRef', { n: entryNumber }))}(?!\\d)`),
      })
      .filter({ visible: true }),
  // The empty state of a story with its switch on and no capture on any branch.
  noCaptures: (page: Page): Locator =>
    page
      .getByText(knownCopy('diagnostics:probe.list.empty.probeOn'), { exact: true })
      .filter({ visible: true }),

  // An opened capture's entry: a link only while the open story's reader sits beneath the hub.
  captureEntryLink: (page: Page, entryNumber: number): Locator =>
    page.getByRole('link', {
      name: knownCopy('diagnostics:deltas.entryLink', {
        entry: knownCopy('entryRef', { n: entryNumber }),
      }),
      exact: true,
    }),
  // The action's first words under the pointer line: the user's own words, so literal.
  captureWords: (page: Page, words: string): Locator =>
    page.getByText(words, { exact: false }).filter({ visible: true }),
  // What the opened capture says of a payload the app can't unpack.
  captureDamaged: (page: Page): Locator =>
    page
      .getByTestId('diagnostics-opened-capture')
      .getByText(knownCopy('diagnostics:probe.capture.unreadable.damaged'), { exact: true }),
  // The strip of an opened capture's sections, on desktop: a tab strip beside the hub's own. A
  // type's tab is named by its label, then by a mark's words while a result isn't exact.
  captureSection: (page: Page, id: 'selected' | 'queries' | CaptureType): Locator => {
    const strip = page.getByRole('tablist', {
      name: knownCopy('diagnostics:probe.sections.strip.label'),
      exact: true,
    })
    if (id === 'selected' || id === 'queries') {
      const name = knownCopy(`diagnostics:probe.sections.strip.${id}`)
      return strip.getByRole('tab', { name, exact: true })
    }
    const type = escapeRegExp(knownCopy(`diagnostics:probe.types.${id}`))
    return strip.getByRole('tab', { name: new RegExp(`^${type}(?!\\w)`) })
  },
  // A row the ranker seated: its name, then what it is, or the name alone for a happening. Its
  // group is the heading's parent.
  captureRetrievedRow: (page: Page, name: string): Locator => {
    const group = page
      .getByRole('heading', {
        name: knownCopy('diagnostics:probe.sections.selected.headings.retrieved'),
        exact: true,
      })
      .locator('..')
    const row = copyPattern('diagnostics:probe.sections.selected.row', {
      fixed: { name },
      texts: ['what'],
    })
    return group
      .getByText(row)
      .or(group.getByText(name, { exact: true }))
      .filter({ visible: true })
  },
  deleteCapture: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('diagnostics:probe.capture.header.delete'),
      exact: true,
    }),
  deleteCaptureDialog: (page: Page): Locator =>
    page
      .getByRole('alertdialog')
      .filter({ hasText: knownCopy('diagnostics:probe.capture.delete.title') }),
  confirmDeleteCapture: (page: Page): Locator =>
    diagnostics.deleteCaptureDialog(page).getByRole('button', {
      name: knownCopy('diagnostics:probe.capture.delete.confirm'),
      exact: true,
    }),
  // The top bar's title, a pushed detail's entry included. A hub covered on the stack keeps its own.
  hubTitle: (page: Page): Locator =>
    page.getByTestId('diagnostics-hub-title').filter({ visible: true }),
  captureHeader: (page: Page): Locator =>
    page.getByTestId('diagnostics-capture-header').filter({ visible: true }),
  noCapture: (page: Page): Locator =>
    page
      .getByText(knownCopy('diagnostics:probe.noCapture.title'), { exact: true })
      .filter({ visible: true }),
  showAllCaptures: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('diagnostics:probe.noCapture.showAll'),
      exact: true,
    }),
  // The header's own: its confirm's button has the same name. Drawn once the payload is unpacked.
  exportCapture: (page: Page): Locator =>
    diagnostics.captureHeader(page).getByRole('button', {
      name: knownCopy('diagnostics:probe.capture.header.export'),
      exact: true,
    }),
  confirmExportCapture: (page: Page): Locator =>
    page
      .getByRole('alertdialog')
      .filter({ hasText: knownCopy('diagnostics:probe.capture.export.title') })
      .getByRole('button', {
        name: knownCopy('diagnostics:probe.capture.export.confirm'),
        exact: true,
      }),
  simulateButton: (page: Page): Locator =>
    diagnostics.captureHeader(page).getByRole('button', {
      name: knownCopy('diagnostics:probe.simulate.header.simulate'),
      exact: true,
    }),
  simulateDone: (page: Page): Locator =>
    diagnostics.captureHeader(page).getByRole('button', {
      name: knownCopy('diagnostics:probe.simulate.header.done'),
      exact: true,
    }),
  captureBudgetInput: (page: Page, type: CaptureType): Locator =>
    page.getByRole('textbox', {
      name: knownCopy('diagnostics:probe.simulate.panel.inputName', {
        group: knownCopy('diagnostics:probe.simulate.panel.groups.budgets'),
        label: knownCopy(`diagnostics:probe.types.${type}`),
      }),
      exact: true,
    }),
  // How many settings differ from the capture's, or that the story's can't be read, which has no role.
  captureSettingsLine: (page: Page): Locator =>
    diagnostics.captureHeader(page).getByTestId('probe-settings-line'),
  captureDiffLine: (page: Page): Locator =>
    page.getByTestId('probe-diff-line').filter({ visible: true }),
  // Its rows are virtualized: `aria-rowcount` holds every listed one and the header.
  captureTypeTable: (page: Page, type: CaptureType): Locator =>
    page
      .getByRole('table', {
        name: knownCopy('diagnostics:probe.sections.tableLabel', {
          type: knownCopy(`diagnostics:probe.types.${type}`),
        }),
        exact: true,
      })
      .filter({ visible: true }),
  // A chip over a type's table, by its id in the slot: `all`, `seated`, `dropped`, `revived`, or
  // simulate's `changes`. In the section alone: the list behind has an `All` of its own.
  captureRowFilter: (page: Page, name: string): Locator =>
    page.getByTestId('capture-section-body').getByRole('button', {
      name: knownCopy(
        name === 'changes'
          ? 'diagnostics:probe.simulate.filters.changes'
          : `diagnostics:probe.sections.filters.${name}`,
      ),
      exact: true,
    }),
}
