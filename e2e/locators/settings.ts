import type { Locator, Page } from '@playwright/test'

import { copyPattern, t } from '../harness/i18n'

// App Settings (app/settings/index.tsx) and its Embedding models tab
// (components/compounds/embedding-models-panel.tsx). Controls resolve through the app's own i18n
// keys (docs/testing.md → Selector strategy, Tier 2); the row anchor is Tier 3.
export const appSettings = {
  // The gear in Home's top bar (ScreenShell's app-root variant).
  openFromHome: (page: Page): Locator =>
    page.getByRole('button', { name: t('chrome.appSettings') }),

  embeddingModelsTab: (page: Page): Locator =>
    page.getByRole('tab', { name: t('settings:tabs.embeddingModels') }),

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

  // Exact: the dialog's title names the same action.
  removeConfirm: (page: Page): Locator =>
    page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('settings:embedding.remove.confirm'), exact: true }),
}
