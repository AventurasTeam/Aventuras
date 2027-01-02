import type { Locator, Page } from '@playwright/test'

import { t } from '../harness/i18n'

// The story-leave abort-confirm (components/compounds/story-leave-dialog.tsx). "Cancel & leave"
// holds "Cancel", so both buttons are scoped to the dialog and matched exactly.
export const storyLeave = {
  dialog: (page: Page): Locator =>
    page.getByRole('alertdialog').filter({ hasText: t('storyLeave.title') }),
  /** Looks at every frame: `toBeHidden` looks up to a second apart, longer than an idle close holds. */
  closed: (page: Page): Promise<unknown> =>
    page.waitForFunction(() => document.querySelector('[role="alertdialog"]') === null, null, {
      polling: 'raf',
    }),
  stay: (page: Page): Locator =>
    storyLeave.dialog(page).getByRole('button', { name: t('storyLeave.stay'), exact: true }),
  cancelAndLeave: (page: Page): Locator =>
    storyLeave
      .dialog(page)
      .getByRole('button', { name: t('storyLeave.cancelAndLeave'), exact: true }),
}
