import type { Locator, Page } from '@playwright/test'

// Toasts (components/ui/toast.tsx) render as role="status" live regions, one per message.
export const toast = {
  withText: (page: Page, message: string | RegExp): Locator =>
    page.getByRole('status').filter({ hasText: message }),
  // The message alone: a toast's text runs on into its action's label, which an anchored copy
  // pattern on the whole toast never matches.
  message: (page: Page, message: string | RegExp): Locator =>
    page.getByRole('status').getByText(message),
  // A toast's single action, beside its Dismiss.
  action: (page: Page, message: string | RegExp, label: string): Locator =>
    toast.withText(page, message).getByRole('button', { name: label, exact: true }),
}
