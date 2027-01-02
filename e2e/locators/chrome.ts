import type { Locator, Page } from '@playwright/test'

import { knownCopy, t } from '../harness/i18n'

// ScreenShell's chrome (components/shells/screen-shell.tsx) and the app Actions menu it opens:
// shared by the screens on the shell, App Settings and the hub too, so no surface file owns them.
export const chrome = {
  // Exact: "Back to categories" and "Back to Browse" (the phone rail Sheet's) also contain "Back".
  back: (page: Page): Locator => page.getByRole('button', { name: t('chrome.back'), exact: true }),

  // On web the trigger's accessible name carries the "(Ctrl+K)" hint, so it anchors on the base label.
  actionsTrigger: (page: Page): Locator =>
    page.getByRole('button', { name: new RegExp(t('chrome.actions')) }),

  // The open menu's search input (actions-menu.tsx's default placeholder): on screen exactly while
  // the overlay is open, so an absence check inside the menu waits on it first.
  actionsSearch: (page: Page): Locator =>
    page.getByPlaceholder(t('chrome.actionsSearch'), { exact: true }),

  // The strip under the top bar, on every in-story screen.
  chapterProgress: (page: Page): Locator =>
    page.getByRole('progressbar', { name: t('chrome.chapterProgress') }),

  // GO TO rows are listbox options (searchable-overlay-list.tsx) named by their label.
  goToReaderRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('chrome.goTo.openReader'), exact: true }),
  goToWorldRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('chrome.goTo.openWorld'), exact: true }),
  goToPlotRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('chrome.goTo.openPlot'), exact: true }),
  goToChapterTimelineRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('chrome.goTo.openChapterTimeline'), exact: true }),
  goToStorySettingsRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('chrome.goTo.openStorySettings'), exact: true }),

  // `STORY TOOLS`' lead row, absent until the story's branch is read and on one with no character.
  setLeadRow: (page: Page): Locator =>
    page.getByRole('option', { name: knownCopy('chrome.storyTools.setLead'), exact: true }),

  // The picker it opens, mounted at the app's root (components/entity/lead-picker-host.tsx).
  leadPicker: (page: Page): Locator =>
    page.getByRole('dialog', { name: knownCopy('world:lead.pickerTitle'), exact: true }),
  // Not exact: a row's name also carries its kind icon's label.
  leadPickerOption: (page: Page, name: string): Locator =>
    chrome.leadPicker(page).getByRole('option', { name }),

  // `APP`'s App Settings row, absent on App Settings itself.
  openAppSettingsRow: (page: Page): Locator =>
    page.getByRole('option', { name: t('settings:actions.openAppSettings'), exact: true }),

  // The hub row in `APP`, present only with the diagnostics gate seeded on.
  diagnosticsHubRow: (page: Page): Locator =>
    page.getByText(t('settings:diagnosticsHub.actionLabel'), { exact: true }),

  // Any guard or confirm on any screen, for a flow that must prompt nothing.
  anyAlertDialog: (page: Page): Locator => page.getByRole('alertdialog'),
}
