import type { Locator, Page } from '@playwright/test'

import type { StoryOverrideTarget } from '@/lib/ai'
import { embeddingTargetKey, type EmbeddingTarget } from '@/lib/db'

import { saveSession } from './save-session'
import { escapeRegExp, knownCopy, t } from '../harness/i18n'

// Story Settings + the embedder swap surfaces (components/story-settings/memory-panel.tsx,
// components/embedder/swap-dialog.tsx). Controls resolve through the app's own i18n keys
// (docs/testing.md → Selector strategy, Tier 2); the testIDs are Tier-3 exceptions, naming
// panel containers or rows whose only name repeats across siblings.
export const storySettings = {
  // Chrome gear on an in-story screen (e.g. the reader) — routes to
  // /story-settings/[storyId].
  openFromReader: (page: Page): Locator =>
    page.getByRole('button', { name: t('chrome.storySettings') }),

  memoryTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('storySettings:tabs.memory') }),

  memoryPanel: (page: Page): Locator => page.getByTestId('memory-panel'),

  // The banner's reason line on the Memory tab (memory-panel.tsx).
  memoryReason: (page: Page, reason: string, params?: Record<string, unknown>): Locator =>
    page.getByText(t(`storySettings:memory.reason.${reason}`, params)),

  // The knob groups HOST the embedder panel (`memoryPanel` above) as a slot between the
  // Classifier and Retrieval-budgets groups — the two are nested, not siblings.
  memoryKnobsPanel: (page: Page): Locator => page.getByTestId('memory-knobs-panel'),

  // The Classifier section's NumberInput (memory-knob-sections.tsx), named by its aria-label. Exact:
  // other knob labels start with `Classifier` too.
  classifierCadence: (page: Page): Locator =>
    page.getByRole('textbox', { name: t('storySettings:memory.knobs.cadence'), exact: true }),

  // The Classifier section's two SwitchRows, each named by its aria-label.
  piggybackToggle: (page: Page): Locator =>
    page.getByRole('switch', {
      name: knownCopy('storySettings:memory.knobs.piggyback'),
      exact: true,
    }),

  mentionedPlaces: (page: Page): Locator =>
    page.getByRole('switch', {
      name: knownCopy('storySettings:memory.knobs.mentionedPlaces'),
      exact: true,
    }),

  runClassifierNow: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('storySettings:memory.classifier.runNow.label'),
      exact: true,
    }),
  // The disabled button's reason, which web shows only as its tooltip's title.
  runNotOpenReason: (page: Page): Locator =>
    page.getByTitle(knownCopy('storySettings:memory.classifier.runNow.notOpen')),

  // Tier 3: display-only scopes with no role (classifier-status-block.tsx, piggyback-record.tsx).
  classifierStatus: (page: Page): Locator => page.getByTestId('classifier-status-block'),
  piggybackRecord: (page: Page): Locator => page.getByTestId('piggyback-record'),

  // Scoped: the same `entry #n` can stand elsewhere on the tab, as in the Probe section's stats.
  recordEntryLink: (page: Page, position: number): Locator =>
    storySettings
      .piggybackRecord(page)
      .getByRole('link', { name: t('entryRef', { n: position }), exact: true }),

  // A Retrieval budgets NumberInput; `Lore` alone would match other names as a substring.
  loreBudget: (page: Page): Locator =>
    page.getByRole('textbox', { name: t('storySettings:memory.knobs.budget.lore'), exact: true }),

  entitiesBudget: (page: Page): Locator =>
    page.getByRole('textbox', {
      name: t('storySettings:memory.knobs.budget.entities'),
      exact: true,
    }),

  // Tier 3, a no-role target: the budgets' summary line, whose copy follows the headroom's state.
  headroomLine: (page: Page): Locator => page.getByTestId('memory-headroom-line'),

  // Inside the sentence that says the narrative model's window is unknown.
  headroomSetWindow: (page: Page): Locator =>
    page.getByRole('link', {
      name: knownCopy('storySettings:memory.headroom.setWindow'),
      exact: true,
    }),

  // The Chapter close section's SwitchRow (ChapterCloseSection), whose aria-label is its label.
  chapterAutoClose: (page: Page): Locator =>
    page.getByRole('switch', { name: t('storySettings:memory.knobs.autoClose') }),

  // A radio Select (memory-knob-sections.tsx): the row carries the press handler, not its label
  // Text, so this queries the radio. Its name is the label plus the mode hint and matches as a
  // substring — the sibling Boost row's hint carries no "Inject", which keeps this to one match.
  keywordInjectOption: (page: Page): Locator =>
    page.getByRole('radio', { name: t('storySettings:memory.knobs.keywordModeOption.inject') }),

  // The Probe section (probe-section.tsx). Exact: the switch's label is one short word.
  probeSwitch: (page: Page): Locator =>
    page.getByRole('switch', { name: knownCopy('storySettings:memory.probe.label'), exact: true }),

  // The count opens the stats line; zero has a line of its own. A covered screen's is filtered out.
  captureStats: (page: Page, count: number): Locator => {
    const line =
      count === 0
        ? page.getByText(knownCopy('storySettings:memory.probe.stats.none'), { exact: true })
        : page.getByText(
            new RegExp(
              `(?<!\\d)${escapeRegExp(knownCopy('storySettings:memory.probe.stats.count', { count }))}`,
            ),
          )
    return line.filter({ visible: true })
  },

  openProbe: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('storySettings:memory.probe.openProbe'),
      exact: true,
    }),

  clearAllCaptures: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('storySettings:memory.probe.clearAll'),
      exact: true,
    }),

  switchEmbedder: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:memory.switchEmbedder') }),

  // getByRole matches `name` as a substring, and the swap dialog's shorter
  // "Re-index this story" is a prefix of this copy — so this locator anchors on
  // the longer "…now" string, which the dialog's button name can't contain.
  reindexNow: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:memory.reindexNow') }),

  // The standalone re-index is gated by a confirm dialog; this is its start button.
  reindexConfirmStart: (page: Page): Locator => page.getByTestId('reindex-confirm-start'),

  // The swap dialog's own title — the observable half of an action that both
  // routes to the memory panel and opens the dialog on top of it.
  swapDialogTitle: (page: Page): Locator => page.getByText(t('storySettings:swap.title')),

  // SwapDialog's CandidateRow testID embeds the whole target, not the model id:
  // a model installed locally AND served by the provider is two rows, and a bare
  // id would match both and trip strict mode. getByTestId matches through
  // Playwright's own selector engine rather than a literal CSS string, so ids
  // containing "/" or ":" need no escaping.
  swapCandidate: (page: Page, target: EmbeddingTarget): Locator =>
    page.getByTestId(`swap-candidate-${embeddingTargetKey(target)}`),

  swapNext: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.next') }),

  // The options pane REPLACES the pick pane inside the same dialog, so `swapDialogTitle` above
  // is absent once a candidate is seated. It names the candidate — what tells a pre-seated
  // dialog from a merely open one.
  swapOptionsTitle: (page: Page, modelLabel: string): Locator =>
    page.getByText(t('storySettings:swap.optionsTitle', { model: modelLabel })),

  // The options-pane actions the suite drives; Keep stays absent, since a locator for an
  // uncovered control reads as coverage.
  swapRelabel: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.relabel') }),

  swapReindex: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.reindex') }),

  // The story-open resume prompt (components/embedder/swap-resume-host.tsx),
  // mounted app-wide off the open story rather than by any one route.
  resumePrompt: (page: Page): Locator => page.getByText(t('storySettings:swap.resumeTitle')),

  resumeLater: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.resumeLater') }),

  // Exact: a substring name would also take any other control whose label holds these words.
  resume: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.resume'), exact: true }),

  resumeCancelSwap: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:swap.cancelSwap'), exact: true }),

  // The prompt's pre-flight callout, by the reason it names.
  resumePreflightReason: (page: Page, reason: string, params?: Record<string, unknown>): Locator =>
    page.getByText(t(`storySettings:swap.preflight.reason.${reason}`, params)),

  // The story-open upgrade prompt (components/embedder/embedding-upgrade-host.tsx),
  // mounted app-wide beside the resume prompt above.
  upgradePrompt: (page: Page): Locator => page.getByText(t('storySettings:upgrade.title')),

  // Tier 3: two of the three labels are verbatim the copy of the surfaces this prompt hands off
  // to — "Keep on the current model" is also the swap dialog's, "Later" the resume prompt's — so
  // a role+name query would stop resolving one element the moment either is in the tree.
  upgradeKeep: (page: Page): Locator => page.getByTestId('upgrade-keep'),
  upgradeLater: (page: Page): Locator => page.getByTestId('upgrade-later'),
  upgradeUpgrade: (page: Page): Locator => page.getByTestId('upgrade-upgrade'),

  generationTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('storySettings:tabs.generation') }),

  // Tier 3: the tab's scope. Every tab's panel stays mounted, so its visibility says which shows.
  generationPanel: (page: Page): Locator => page.getByTestId('generation-panel'),

  // Each in its own group: wrap point of view's options start with `1st` and `3rd` too. A cell's
  // name is its label and then the wizard's line for the same value.
  modeOption: (page: Page, mode: 'adventure' | 'creative'): Locator =>
    page
      .getByRole('radiogroup', { name: knownCopy('storySettings:generation.mode'), exact: true })
      .getByRole('radio', {
        name: `${knownCopy(`storySettings:generation.modeOption.${mode}`)} ${knownCopy(`wizard:frame.mode.${mode}.description`)}`,
        exact: true,
      }),
  modeLockedLine: (page: Page): Locator =>
    storySettings
      .generationPanel(page)
      .getByText(knownCopy('storySettings:generation.modeLocked'), { exact: true }),
  narrationOption: (page: Page, narration: 'first' | 'second' | 'third'): Locator =>
    page
      .getByRole('radiogroup', {
        name: knownCopy('storySettings:generation.narration'),
        exact: true,
      })
      .getByRole('radio', {
        name: `${knownCopy(`storySettings:generation.narrationOption.${narration}`)} ${knownCopy(`wizard:frame.narration.${narration}.description`)}`,
        exact: true,
      }),

  // The closed field: its name goes on with the lead's own once the branch has one.
  leadField: (page: Page): Locator =>
    page.getByRole('button', {
      name: new RegExp(`^${escapeRegExp(knownCopy('storySettings:generation.lead'))}`),
    }),
  // Page-scoped: the list portals out of the field. An option's name holds its kind's too.
  leadOption: (page: Page, name: string): Locator => page.getByRole('option', { name }),
  leadNoneOption: (page: Page): Locator =>
    page.getByRole('option', {
      name: knownCopy('storySettings:generation.leadNone'),
      exact: true,
    }),

  // Exact: the prose under it is named `Genre description`.
  genreLabel: (page: Page): Locator =>
    page.getByRole('textbox', { name: knownCopy('storySettings:generation.genre'), exact: true }),
  toneBody: (page: Page): Locator =>
    page.getByRole('textbox', {
      name: knownCopy('storySettings:generation.toneBody'),
      exact: true,
    }),

  // The definitional confirm's line about the branches a save doesn't check.
  otherBranchesNote: (page: Page, count: number): Locator =>
    page
      .getByRole('alertdialog')
      .getByText(knownCopy('storySettings:confirm.otherBranchesNoLead', { count })),

  // The save bar's own line for a lead the draft needs: the reason after its tab's name.
  leadRequiredReason: (page: Page): Locator =>
    saveSession.saveBar(page).getByLabel(
      knownCopy('storySettings:save.invalidOnTab', {
        tab: knownCopy('storySettings:tabs.generation'),
        reason: knownCopy('storySettings:generation.leadRequired'),
      }),
      { exact: true },
    ),

  authoringAidsPanel: (page: Page): Locator => page.getByTestId('authoring-aids-panel'),

  suggestionsToggle: (page: Page): Locator =>
    page.getByRole('switch', { name: t('storySettings:generation.suggestions') }),

  // Tier 3: the label inputs repeat per row and share one placeholder as their
  // only accessible name, so a role query would match every row at once.
  categoryLabel: (page: Page, categoryId: string): Locator =>
    page.getByTestId(`suggestion-category-label-${categoryId}`),

  countIncrement: (page: Page): Locator =>
    page.getByRole('button', { name: t('storySettings:generation.countIncrement') }),

  modelsTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('storySettings:tabs.models') }),

  modelsPanel: (page: Page): Locator => page.getByTestId('models-panel'),

  advancedTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('storySettings:tabs.advanced') }),

  advancedPanel: (page: Page): Locator => page.getByTestId('advanced-panel'),

  // Scope anchor: the row View carries no role or name, and its picker trigger is named by the
  // shared `pickModel` placeholder every sibling row repeats. Typed, so a renamed target fails
  // the typecheck rather than resolving to an empty locator mid-run.
  modelRow: (page: Page, target: StoryOverrideTarget): Locator =>
    page.getByTestId(`model-row-${target}`),

  // Named by the placeholder only while the row is empty; once pinned the name becomes
  // t('modelPicker.selectedModel'). Nothing reopens a pinned row — clearing uses `clearOverride`.
  modelPickerTrigger: (row: Locator): Locator =>
    row.getByRole('button', { name: t('storySettings:models.pickModel') }),

  // Not getByRole('combobox'): the panel's own `Add override` Select trigger carries that role
  // too (rn-primitives), so a role query matches two elements. Page-scoped, not row-scoped,
  // because SearchableOverlayList portals the whole overlay out of the row.
  modelPickerSearch: (page: Page): Locator =>
    page.getByPlaceholder(t('modelPicker.searchPlaceholder')),

  // Page-scoped for the same reason as the search field. Each option renders the
  // model id as its own text, so no testID is needed to name one.
  modelPickerOption: (page: Page, modelId: string): Locator =>
    page.getByRole('option').filter({ hasText: modelId }),

  // The row's `×`. The label interpolates the target's display copy, which the
  // caller has to pass: narrative and the agents read it from different keys.
  clearOverride: (row: Locator, targetLabel: string): Locator =>
    row.getByRole('button', {
      name: t('storySettings:models.clearOverride', { target: targetLabel }),
    }),

  // Tier 3: the row's settings toggle (models-panel.tsx), whose name follows its open state.
  overrideSettingsToggle: (page: Page, target: string): Locator =>
    page.getByTestId(`model-row-${target}-settings-toggle`),

  // The form's custom JSON disclosure and field; every row repeats them, so each takes its row.
  overrideCustomJsonToggle: (row: Locator): Locator =>
    row.getByRole('button', { name: t('modelSettings.customJson.label'), exact: true }),

  overrideCustomJson: (row: Locator): Locator =>
    row.getByRole('textbox', { name: t('modelSettings.customJson.field'), exact: true }),

  // Shared row-save-session chrome (save-session.ts).
  save: saveSession.saveBarSave,

  discard: saveSession.saveBarDiscard,

  // The menu's only route jump, and the one this surface routes through its
  // save-session guard. Gated on the diagnostics flag — seed it on first.
  diagnosticsHubRow: (page: Page): Locator =>
    page.getByText(t('settings:diagnosticsHub.actionLabel'), { exact: true }),

  // Shared row-save-session chrome (save-session.ts).
  unsavedDialog: saveSession.unsavedDialog,
  unsavedDiscard: saveSession.unsavedDiscard,
  unsavedSave: saveSession.unsavedSave,
  unsavedCancel: saveSession.unsavedCancel,

  aboutTab: (page: Page): Locator => page.getByRole('tab', { name: t('storySettings:tabs.about') }),

  aboutPanel: (page: Page): Locator => page.getByTestId('about-panel'),

  aboutTitle: (page: Page): Locator => page.getByTestId('about-title'),

  breadcrumb: (page: Page): Locator => page.getByTestId('story-settings-breadcrumb'),

  // Parent segments render with accessibilityRole="link", the current one as plain text — the
  // role is what separates the segment that leaves the surface from the one that is it.
  breadcrumbStory: (page: Page, title: string): Locator =>
    storySettings.breadcrumb(page).getByRole('link', { name: title }),

  // Wrap point of view is a segmented Select, so each option is a radio. Named,
  // not indexed: the two labels are the only thing distinguishing them.
  wrapPovOption: (page: Page, pov: 'first' | 'third'): Locator =>
    page.getByRole('radio', { name: t(`storySettings:generation.wrapPov.${pov}`) }),

  // Tier 3: its label ("Save anyway") starts with the save bar's own "Save", which `save` above
  // matches as an anchored regex — a role query for either resolves both while this dialog is
  // open, since the save bar stays in the tree behind it.
  confirmSaveAnyway: (page: Page): Locator => page.getByTestId('confirm-save-anyway'),
}
