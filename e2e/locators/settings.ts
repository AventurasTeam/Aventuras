import type { Locator, Page } from '@playwright/test'

import type { BadgeCapability, BadgeVisual } from '@/components/app-settings/capability-badge'
import type { ModelSectionKind } from '@/components/app-settings/model-sections'
import type { LiveAgentId, ProviderType } from '@/lib/ai'
import type { ReaderFontScale, ReasoningLevel } from '@/lib/db'
import type { DensitySetting } from '@/lib/density'
import type { CuratedAccentSlot, ThemeNameKey } from '@/lib/themes'

import { storySettings } from './story-settings'
import { copyPattern, escapeRegExp, knownCopy, t } from '../harness/i18n'

// Keyed so a state the badge gains fails the typecheck here.
const BADGE_STATES = {
  'detected-on': true,
  'user-on': true,
  off: true,
  'user-off': true,
  unknown: true,
} as const satisfies Record<BadgeVisual, true>

// Tier 3, section scope: both sections repeat `+ Add custom model id` and its input.
const modelSectionOf = (card: Locator, section: ModelSectionKind): Locator =>
  card.getByTestId(`model-section-${section}`)

// A theme option is named by its display name: System, or a theme's nameKey through t().
type ThemeOptionKey = 'system' | (ThemeNameKey extends `settings:themes.${infer K}` ? K : never)

const EMBEDDER_BACKEND_KEY = {
  local: 'settings:embedderDefault.backendLocal',
  provider: 'settings:embedderDefault.backendProvider',
} as const

// The Memory tab's first section and its default-embedder card.
const MEMORY_HEADING_KEY = {
  chapterClose: 'storySettings:memory.knobs.chapterClose',
  embedder: 'settings:embedderDefault.heading',
} as const

// The Profiles controls' copy in one table, so a renamed key changes once; knownCopy fails on any
// key the locale lacks.
const PROFILES_COPY = {
  newProfile: 'settings:profiles.create.button',
  newProfileTitle: 'settings:profiles.create.title',
  newProfileName: 'settings:profiles.create.name',
  newProfileCreate: 'settings:profiles.create.confirm',
  cardHeader: 'settings:profiles.card.headerLabel',
  cardMenu: 'settings:profiles.card.menuLabel',
  cardName: 'settings:profiles.card.name',
  duplicate: 'settings:profiles.duplicate.menu',
  delete: 'settings:profiles.delete.menu',
  deleteConfirm: 'settings:profiles.delete.confirm',
  deleteUnsets: 'settings:profiles.delete.agents',
  deleteDraftOnlyBack: 'settings:profiles.delete.draftOnlyBack',
  reset: 'settings:profiles.reset.button',
  resetConfirm: 'settings:profiles.reset.confirm',
  modelPlaceholder: 'common:modelSettings.model.placeholder',
  reasoning: 'common:modelSettings.reasoning.label',
  timeout: 'common:modelSettings.timeout.label',
  customJson: 'common:modelSettings.customJson.label',
  customJsonInput: 'common:modelSettings.customJson.field',
} as const

// App Settings controls resolve through i18n keys (docs/testing.md → Selector strategy, Tier 2);
// card/row anchors are Tier 3.
export const appSettings = {
  // The gear in Home's top bar (ScreenShell's app-root variant).
  openFromHome: (page: Page): Locator =>
    page.getByRole('button', { name: t('chrome.appSettings') }),

  providersTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('settings:tabs.providers'), exact: true }),

  profilesTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('settings:tabs.profiles'), exact: true }),

  embeddingModelsTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('settings:tabs.embeddingModels') }),

  memoryTab: (page: Page): Locator =>
    page.getByRole('tab', { name: knownCopy('settings:tabs.memory'), exact: true }),

  composerTab: (page: Page): Locator =>
    page.getByRole('tab', { name: knownCopy('settings:tabs.composer'), exact: true }),

  loreCapDecrement: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('settings:storyDefaults.limits.decrement'),
      exact: true,
    }),

  diagnosticsTab: (page: Page): Locator =>
    page.getByRole('tab', { name: knownCopy('settings:tabs.diagnostics'), exact: true }),

  diagnosticsCapture: (page: Page): Locator =>
    page.getByRole('switch', { name: knownCopy('settings:diagnostics.enableLabel'), exact: true }),

  memoryHeading: (page: Page, heading: keyof typeof MEMORY_HEADING_KEY): Locator =>
    page.getByRole('heading', { name: knownCopy(MEMORY_HEADING_KEY[heading]), exact: true }),

  // The default-embedder card's backend toggle: a segment Select renders a radiogroup named by its
  // label, each option a radio named by its text.
  embedderBackend: (page: Page, backend: keyof typeof EMBEDDER_BACKEND_KEY): Locator =>
    page
      .getByRole('radiogroup', {
        name: knownCopy('settings:embedderDefault.backendLabel'),
        exact: true,
      })
      .getByRole('radio', { name: knownCopy(EMBEDDER_BACKEND_KEY[backend]), exact: true }),

  // The provider backend's one picker, grouped by provider; a dropdown Select is named by its
  // label whatever its value (select.tsx).
  embedderModelPicker: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('settings:embedderDefault.modelSelectLabel'),
      exact: true,
    }),

  // Options are named by model id; the listbox portals out of the card, so it is page-scoped.
  embedderModelOption: (page: Page, modelId: string): Locator =>
    page.getByRole('option', { name: modelId, exact: true }),

  // A failed probe's copy for its kind, shown inline on the card.
  embedderProbeFailure: (page: Page, kind: 'init' | 'call' | 'endpoint-changed'): Locator =>
    page.getByText(knownCopy(`settings:embedderDefault.testFailed.${kind}`), { exact: true }),

  embedderProbeRetry: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy('settings:embedderDefault.retry'), exact: true }),

  // Tier 3, repeated-card scope anchor: every card repeats the same control names.
  providerCard: (page: Page, providerId: string): Locator =>
    page.getByTestId(`provider-card-${providerId}`),

  // The card's accordion trigger ("<name> · <type>"); pressing it toggles the card open, and
  // `aria-expanded` says which. The body's name field holds the name as an input value.
  providerCardHeader: (card: Locator, displayName: string, type: ProviderType): Locator => {
    knownCopy('settings:providers.card.headerLabel')
    return card.getByRole('button', {
      name: t('settings:providers.card.headerLabel', {
        name: displayName,
        type: t(`settings:providers.types.${type}`),
      }),
      exact: true,
    })
  },

  keyEdit: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy('settings:providers.card.key.edit'), exact: true }),

  // An empty key shows `Add key` where a stored one shows `Edit`.
  keyAdd: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy('settings:providers.card.key.add'), exact: true }),

  // A secure input has no role, so its label finds it.
  keyInput: (card: Locator): Locator =>
    card.getByLabel(knownCopy('settings:providers.card.key.inputLabel'), { exact: true }),

  // A masked key shows its last three characters; the spec's keys differ in those.
  maskedKeyEndingIn: (card: Locator, key: string): Locator =>
    card.getByText(new RegExp(`${escapeRegExp(key.slice(-3))}$`)),

  // The whole key as text, which the card never shows.
  keyInClear: (card: Locator, key: string): Locator => card.getByText(key),

  // The trigger's name carries the provider's display name ("More actions for <name>").
  cardMenu: (card: Locator, displayName: string): Locator => {
    knownCopy('settings:providers.card.menu.label')
    return card.getByRole('button', {
      name: t('settings:providers.card.menu.label', { name: displayName }),
      exact: true,
    })
  },

  // The menu portals out of the card, so its entries are page-scoped.
  setDefaultMenuItem: (page: Page): Locator =>
    page.getByRole('menuitem', {
      name: knownCopy('settings:providers.card.menu.setDefault'),
      exact: true,
    }),

  clearModelCacheMenuItem: (page: Page): Locator =>
    page.getByRole('menuitem', {
      name: knownCopy('settings:providers.card.menu.clearModelCache'),
      exact: true,
    }),

  // Exact and role-scoped: the card's key field has a `Remove` button, and an embedding row's
  // menu item `Remove…` holds the word.
  providerRemoveMenuItem: (page: Page): Locator =>
    page.getByRole('menuitem', {
      name: knownCopy('settings:providers.card.menu.remove'),
      exact: true,
    }),

  // The blocker and the confirm are both alertdialogs, each told by its buttons.
  providerDeleteDialog: (page: Page): Locator =>
    page.getByRole('alertdialog').filter({
      has: page
        .getByRole('button', { name: knownCopy('settings:providers.delete.ok'), exact: true })
        .or(
          page.getByRole('button', {
            name: knownCopy('settings:providers.delete.confirm'),
            exact: true,
          }),
        ),
    }),

  providerDeleteConfirm: (dialog: Locator): Locator =>
    dialog.getByRole('button', {
      name: knownCopy('settings:providers.delete.confirm'),
      exact: true,
    }),

  providerDeleteCancel: (dialog: Locator): Locator =>
    dialog.getByRole('button', { name: knownCopy('cancel'), exact: true }),

  providerDeleteOk: (dialog: Locator): Locator =>
    dialog.getByRole('button', { name: knownCopy('settings:providers.delete.ok'), exact: true }),

  defaultBadge: (card: Locator): Locator =>
    card.getByText(knownCopy('settings:providers.card.defaultBadge')),

  modelsNotFetched: (card: Locator): Locator =>
    card.getByText(knownCopy('settings:providers.card.models.notFetched')),

  modelSection: modelSectionOf,

  // The toggle's name carries the count (`Text models · 3`), which the pattern leaves open.
  modelSectionHead: (card: Locator, section: ModelSectionKind): Locator =>
    modelSectionOf(card, section).getByRole('button', {
      name: copyPattern('settings:providers.models.sections.headLabel', {
        fixed: { name: knownCopy(`settings:providers.models.sections.${section}`) },
        texts: ['count'],
      }),
    }),

  // Tier 3, virtualized-row anchor; the id is part of the test id.
  providerModelRow: (card: Locator, section: ModelSectionKind, modelId: string): Locator =>
    card.getByTestId(`model-row-${section}-${modelId}`),

  // A badge's name follows its state, so any state's name for its capability finds it.
  badge: (row: Locator, capability: BadgeCapability): Locator => {
    const label = knownCopy(`settings:providers.models.badges.${capability}`)
    const names = Object.keys(BADGE_STATES).map((visual) => {
      const key = `settings:providers.models.badgeState.${visual}`
      knownCopy(key)
      return escapeRegExp(t(key, { capability: label }))
    })
    return row.getByRole('button', { name: new RegExp(`^(?:${names.join('|')})$`) })
  },

  // The star is named for what a press does; either name finds it.
  favoriteStar: (row: Locator, modelId: string): Locator => {
    knownCopy('settings:providers.models.row.favorite')
    knownCopy('settings:providers.models.row.unfavorite')
    return row
      .getByRole('button', {
        name: t('settings:providers.models.row.favorite', { model: modelId }),
        exact: true,
      })
      .or(
        row.getByRole('button', {
          name: t('settings:providers.models.row.unfavorite', { model: modelId }),
          exact: true,
        }),
      )
  },

  // The chip's name carries its figure and state, so each state's pattern finds it.
  windowChip: (row: Locator): Locator => {
    const chip = (key: string, numbers: string[] = []) =>
      row.getByRole('button', {
        name: copyPattern(`settings:providers.models.window.chip.${key}`, { numbers }),
      })
    knownCopy('settings:providers.models.window.chip.unknown')
    return chip('configured', ['tokens'])
      .or(chip('detected', ['tokens']))
      .or(chip('unknown'))
  },

  // A Popover on desktop, named for its model; it portals out of the row, so it is page-scoped.
  windowEditor: (page: Page, modelId: string): Locator => {
    knownCopy('settings:providers.models.window.title')
    return page.getByRole('dialog', {
      name: t('settings:providers.models.window.title', { model: modelId }),
      exact: true,
    })
  },

  windowInput: (editor: Locator): Locator =>
    editor.getByRole('textbox', {
      name: knownCopy('settings:providers.models.window.inputLabel'),
      exact: true,
    }),

  windowSave: (editor: Locator): Locator =>
    editor.getByRole('button', {
      name: knownCopy('settings:providers.models.window.save'),
      exact: true,
    }),

  windowClear: (editor: Locator): Locator =>
    editor.getByRole('button', {
      name: knownCopy('settings:providers.models.window.clear'),
      exact: true,
    }),

  addCustomModel: (section: Locator): Locator =>
    section.getByRole('button', {
      name: knownCopy('settings:providers.models.sections.addCustom.open'),
      exact: true,
    }),

  addCustomModelInput: (section: Locator): Locator =>
    section.getByRole('textbox', {
      name: knownCopy('settings:providers.models.sections.addCustom.inputLabel'),
      exact: true,
    }),

  // Exact: a row's star is named `Add <id> to favorites`.
  addCustomModelSubmit: (section: Locator): Locator =>
    section.getByRole('button', {
      name: knownCopy('settings:providers.models.sections.addCustom.submit'),
      exact: true,
    }),

  // Exact: `Remove a/b` is inside `Remove a/b:v2`.
  removeCustomModel: (row: Locator, modelId: string): Locator => {
    knownCopy('settings:providers.models.row.remove')
    return row.getByRole('button', {
      name: t('settings:providers.models.row.remove', { model: modelId }),
      exact: true,
    })
  },

  addProvider: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy('settings:providers.add.button') }),

  // A Popover on desktop, whose content takes `dialog` or `menu` as its role.
  addPicker: (page: Page): Locator => {
    const name = knownCopy('settings:providers.add.pickerLabel')
    return page.getByRole('dialog', { name }).or(page.getByRole('menu', { name }))
  },

  // A type's name also labels a card's badge, so the entry is found inside the picker.
  addPickerType: (picker: Locator, type: ProviderType): Locator =>
    picker.getByText(knownCopy(`settings:providers.types.${type}`), { exact: true }),

  addEndpointDialog: (page: Page): Locator =>
    page.getByRole('dialog', { name: knownCopy('settings:providers.add.endpoint.title') }),

  addEndpointInput: (dialog: Locator): Locator =>
    dialog.getByPlaceholder(knownCopy('settings:providers.add.endpoint.placeholder')),

  addEndpointConfirm: (dialog: Locator): Locator =>
    dialog.getByRole('button', {
      name: knownCopy('settings:providers.add.endpoint.confirm'),
      exact: true,
    }),

  // Tier 3, an agent card's scope anchor: every card repeats the form's names. The narrative card
  // has its own, `narrativeProfileCard`.
  profileCard: (page: Page, profileId: string): Locator =>
    page.getByTestId(`profile-card-${profileId}`),

  // Tier 3: the narrative card has no header or menu of its own to name it.
  narrativeProfileCard: (page: Page): Locator => page.getByTestId('narrative-profile-card'),

  // The accordion trigger, named for the saved profile; `aria-expanded` says whether it is open.
  profileCardHeader: (card: Locator, name: string): Locator => {
    knownCopy(PROFILES_COPY.cardHeader)
    return card.getByRole('button', { name: t(PROFILES_COPY.cardHeader, { name }), exact: true })
  },

  profileCardMenu: (card: Locator, name: string): Locator => {
    knownCopy(PROFILES_COPY.cardMenu)
    return card.getByRole('button', { name: t(PROFILES_COPY.cardMenu, { name }), exact: true })
  },

  // The menu portals out of the card, so its entries are page-scoped.
  profileDuplicateItem: (page: Page): Locator =>
    page.getByRole('menuitem', { name: knownCopy(PROFILES_COPY.duplicate), exact: true }),

  profileDeleteItem: (page: Page): Locator =>
    page.getByRole('menuitem', { name: knownCopy(PROFILES_COPY.delete), exact: true }),

  profileNameField: (card: Locator): Locator =>
    card.getByRole('textbox', { name: knownCopy(PROFILES_COPY.cardName), exact: true }),

  // The picker's trigger while the profile has no model.
  profileNoModel: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy(PROFILES_COPY.modelPlaceholder), exact: true }),

  // Named by the placeholder until a model is picked, `Selected model <id>` after.
  profileModelTrigger: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy(PROFILES_COPY.modelPlaceholder), exact: true }).or(
      card.getByRole('button', {
        name: copyPattern('modelPicker.selectedModel', { texts: ['modelId'] }),
      }),
    ),

  // The picker's overlay is the one Story Settings' rows open.
  profileModelSearch: storySettings.modelPickerSearch,
  profileModelOption: storySettings.modelPickerOption,

  // A dropdown Select is named by its label whatever its value (select.tsx).
  profileReasoning: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy(PROFILES_COPY.reasoning), exact: true }),

  // The listbox portals out of the card; only one Select is open at a time.
  profileReasoningOption: (page: Page, level: ReasoningLevel): Locator =>
    page.getByRole('option', {
      name: knownCopy(`common:modelSettings.reasoning.level.${level}`),
      exact: true,
    }),

  // The slider's number input; the track beside it is a `slider` of the same name.
  profileTimeout: (card: Locator): Locator =>
    card.getByRole('textbox', { name: knownCopy(PROFILES_COPY.timeout), exact: true }),

  profileCustomJsonToggle: (card: Locator): Locator =>
    card.getByRole('button', { name: knownCopy(PROFILES_COPY.customJson), exact: true }),

  profileCustomJson: (card: Locator): Locator =>
    card.getByRole('textbox', { name: knownCopy(PROFILES_COPY.customJsonInput), exact: true }),

  newProfile: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy(PROFILES_COPY.newProfile), exact: true }),

  // Told from the `⋯` Popover, a dialog too, by its title.
  newProfileDialog: (page: Page): Locator =>
    page
      .getByRole('dialog')
      .filter({ has: page.getByText(knownCopy(PROFILES_COPY.newProfileTitle), { exact: true }) }),

  newProfileName: (dialog: Locator): Locator =>
    dialog.getByRole('textbox', { name: knownCopy(PROFILES_COPY.newProfileName), exact: true }),

  newProfileCreate: (dialog: Locator): Locator =>
    dialog.getByRole('button', { name: knownCopy(PROFILES_COPY.newProfileCreate), exact: true }),

  // The delete confirm and the reset dialog are both alertdialogs; each is told by its button.
  profileDeleteDialog: (page: Page): Locator =>
    page.getByRole('alertdialog').filter({
      has: page.getByRole('button', { name: knownCopy(PROFILES_COPY.deleteConfirm), exact: true }),
    }),

  profileDeleteConfirm: (dialog: Locator): Locator =>
    dialog.getByRole('button', { name: knownCopy(PROFILES_COPY.deleteConfirm), exact: true }),

  // The confirm's impact lines, one text each: the agents whose stored row the delete unsets.
  profileDeleteUnsets: (dialog: Locator, agents: readonly LiveAgentId[]): Locator =>
    dialog.getByText(
      knownCopy(PROFILES_COPY.deleteUnsets, {
        count: agents.length,
        agents: agents
          .map((agent) => knownCopy(`settings:profiles.assignments.agent.${agent}`))
          .join(', '),
      }),
      { exact: true },
    ),

  // A row only the unsaved draft gave the profile, going back to its stored profile.
  profileDeleteDraftOnlyBack: (dialog: Locator, agent: LiveAgentId, backTo: string): Locator =>
    dialog.getByText(
      knownCopy(PROFILES_COPY.deleteDraftOnlyBack, {
        agent: knownCopy(`settings:profiles.assignments.agent.${agent}`),
        profile: backTo,
      }),
      { exact: true },
    ),

  resetProfiles: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy(PROFILES_COPY.reset), exact: true }),

  resetProfilesDialog: (page: Page): Locator =>
    page.getByRole('alertdialog').filter({
      has: page.getByRole('button', { name: knownCopy(PROFILES_COPY.resetConfirm), exact: true }),
    }),

  resetProfilesConfirm: (dialog: Locator): Locator =>
    dialog.getByRole('button', { name: knownCopy(PROFILES_COPY.resetConfirm), exact: true }),

  // Tier 3, repeated-row scope anchor: every row's trigger is a dropdown over the same profiles.
  assignmentRow: (page: Page, agent: LiveAgentId): Locator =>
    page.getByTestId(`assignment-row-${agent}`),

  assignmentTrigger: (row: Locator, agent: LiveAgentId): Locator =>
    row.getByRole('button', {
      name: knownCopy(`settings:profiles.assignments.agent.${agent}`),
      exact: true,
    }),

  // Options are named by profile name; the listbox portals out of the row. Exact: `Seed
  // Classifier` is inside `Seed Classifier (copy)`.
  assignmentOption: (page: Page, profileName: string): Locator =>
    page.getByRole('option', { name: profileName, exact: true }),

  // Tier 3, repeated-row scope anchor: every story's status row repeats the same link.
  storyStatusOpenSettings: (page: Page, storyId: string): Locator =>
    page.getByTestId(`embedding-status-row-${storyId}`).getByRole('button', {
      name: copyPattern('settings:embedding.status.openStorySettingsA11y', { texts: ['title'] }),
    }),

  // Tier 3, repeated-row scope anchor: every installed row repeats the same control names.
  modelRow: (page: Page, modelId: string): Locator =>
    page.getByTestId(`embedding-model-row-${modelId}`),

  // The id in the row's header; pressing it toggles the row open.
  rowHeader: (row: Locator, modelId: string): Locator => row.getByText(modelId).first(),

  testEmbedder: (row: Locator): Locator =>
    row.getByRole('button', {
      name: copyPattern('settings:embedding.testA11y', { texts: ['model'] }),
    }),

  missingFiles: (row: Locator, files: string): Locator =>
    row.getByText(t('settings:embedding.missingFiles', { files })),

  // The status may render as text or as a labelled icon.
  statusPassed: (row: Locator): Locator =>
    row
      .getByText(t('settings:embedding.statusPassed'))
      .or(row.getByLabel(t('settings:embedding.statusPassed')))
      .first(),

  lastTested: (row: Locator): Locator =>
    row.getByText(copyPattern('settings:embedding.lastTested', { texts: ['time'] })),

  rowMenu: (row: Locator): Locator =>
    row.getByRole('button', {
      name: copyPattern('settings:embedding.rowMenuA11y', { texts: ['model'] }),
    }),

  // The menu portals out of the row, so its item is page-scoped.
  removeMenuItem: (page: Page): Locator =>
    page.getByRole('menuitem', { name: t('settings:embedding.remove.menuItem') }),

  removeDialog: (page: Page): Locator => page.getByRole('alertdialog'),

  removeConfirm: (page: Page): Locator =>
    page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('settings:embedding.remove.confirm'), exact: true }),

  // `+ Add model`: an ImporterMenu, whose button text is its name; the menu portals out of the tab,
  // so its items are page-scoped.
  addModel: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy('settings:embedding.addModel'), exact: true }),

  addModelImport: (page: Page): Locator =>
    page.getByRole('menuitem', { name: knownCopy('settings:embedding.addImport'), exact: true }),

  // The import confirmation's `Model id`. Its FormRow label isn't bound to the input, so the name
  // may not reach it; the testID sits on the same input, so the union is one element.
  importModelId: (page: Page): Locator =>
    page
      .getByRole('textbox', { name: knownCopy('embedder:import.modelIdLabel').trim() })
      .or(page.getByTestId('embedder-import-model-id')),

  // A disabled `Import` may compose its reason into the name; the testID reaches it then.
  importSubmit: (page: Page): Locator =>
    page
      .getByRole('button', { name: knownCopy('embedder:action.import'), exact: true })
      .or(page.getByTestId('embedder-import-submit')),

  // A picked file's row in the confirmation's file list.
  importFile: (page: Page, fileName: string): Locator => page.getByText(fileName).first(),

  // A platform offering more than one EP (macOS, Windows) names the EP that failed.
  importSmokeFailed: (page: Page): Locator =>
    page
      .getByText(knownCopy('embedder:import.smokeFailedOneEp'))
      .or(page.getByText(copyPattern('embedder:import.smokeFailed', { texts: ['ep'] })))
      .first(),

  customTag: (row: Locator): Locator =>
    row.getByText(knownCopy('settings:embedding.tagCustom'), { exact: true }),

  // In the expanded row; the collapsed line reads `<size> · dim <n>`, a different string.
  nativeDim: (row: Locator, dim: number): Locator =>
    row.getByText(t('settings:embedding.nativeDim', { dim }), { exact: true }),

  appearanceTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('settings:tabs.appearance'), exact: true }),

  // A dropdown Select is named by its label whatever its value (select.tsx).
  themeSelect: (page: Page): Locator =>
    page.getByRole('button', { name: knownCopy('settings:appearance.theme.label'), exact: true }),

  // The listbox portals out of the panel; only one Select is open at a time.
  themeOption: (page: Page, theme: ThemeOptionKey): Locator =>
    page.getByRole('option', { name: knownCopy(`settings:themes.${theme}`), exact: true }),

  // Default's description makes Select render Density as a radio group, and a radio's name is its
  // label then its description, so the match is anchored at the start.
  densityOption: (page: Page, density: DensitySetting): Locator =>
    page
      .getByRole('radiogroup', {
        name: knownCopy('settings:appearance.density.label'),
        exact: true,
      })
      .getByRole('radio', {
        name: new RegExp(`^${escapeRegExp(knownCopy(`settings:appearance.density.${density}`))}`),
      }),

  // Exact: `L` is inside `XL`.
  fontSizeOption: (page: Page, scale: ReaderFontScale): Locator =>
    page
      .getByRole('radiogroup', {
        name: knownCopy('settings:appearance.fontSize.label'),
        exact: true,
      })
      .getByRole('radio', {
        name: knownCopy(`settings:appearance.fontSize.${scale}`),
        exact: true,
      }),

  accentSwatch: (page: Page, slot: CuratedAccentSlot): Locator =>
    page.getByRole('button', { name: knownCopy(`common:colorPicker.slot.${slot}`), exact: true }),

  useThemeAccent: (page: Page): Locator =>
    page.getByRole('button', {
      name: knownCopy('settings:appearance.accent.useThemeAccent'),
      exact: true,
    }),

  jumpToBottomSwitch: (page: Page): Locator =>
    page.getByRole('switch', {
      name: knownCopy('settings:appearance.jumpToBottom.label'),
      exact: true,
    }),
}
