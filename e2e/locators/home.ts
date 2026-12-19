import type { Locator, Page } from '@playwright/test'

import { t } from '../harness/i18n'

// The story list's app banner variants the specs reach, each by its message and CTA keys.
const APP_BANNER = {
  'no-providers': {
    message: 'landing:banner.aiNotConfigured',
    cta: 'landing:banner.setUpProvider',
  },
  'no-embedder': {
    message: 'landing:banner.memoryNotConfigured',
    cta: 'landing:banner.openSettings',
  },
} as const

type AppBannerVariant = keyof typeof APP_BANNER

// Home-screen locators resolved through the app's own i18n keys, so copy
// changes and locale growth propagate here for free and a renamed key fails
// loudly (docs/testing.md → Selector strategy, Tier 2).
export const home = {
  // The per-story open control. Its accessible name is unique per row
  // (t('storyCard.open', { title })), so it doubles as a row selector.
  openStory: (page: Page, title: string): Locator =>
    page.getByRole('button', { name: t('storyCard.open', { title }) }),

  // The list header count: t('landing:list.total', { count }).
  listTotal: (page: Page, count: number): Locator =>
    page.getByText(t('landing:list.total', { count }), { exact: false }),

  // Starts the wizard (goes straight to /wizard when no live session exists).
  newStory: (page: Page): Locator => page.getByRole('button', { name: t('landing:list.newStory') }),

  // The per-card overflow trigger: its own label repeats on every card, so it is reached
  // through the open button — the only per-card unique name — and a hop to their shared parent.
  storyActions: (page: Page, title: string): Locator =>
    page
      .getByRole('button', { name: t('storyCard.open', { title }) })
      .locator('..')
      .getByRole('button', { name: t('storyCard.actionsLabel') }),

  // Exact: a copy's card is named `Open <title> (copy)`, which the substring match above takes too.
  openStoryExact: (page: Page, title: string): Locator =>
    page.getByRole('button', { name: t('storyCard.open', { title }), exact: true }),

  storyActionsExact: (page: Page, title: string): Locator =>
    home
      .openStoryExact(page, title)
      .locator('..')
      .getByRole('button', { name: t('storyCard.actionsLabel') }),

  duplicate: (page: Page): Locator =>
    page.getByRole('menuitem', { name: t('storyCard.duplicate'), exact: true }),

  // The card's overflow entries are menu items, not plain text: the press
  // handler is on the row and its accessible name is the label.
  editInfo: (page: Page): Locator => page.getByRole('menuitem', { name: t('storyCard.editInfo') }),

  // The empty list's one CTA: `+ New story` hides while no story exists.
  createFirstStory: (page: Page): Locator =>
    page.getByRole('button', { name: t('landing:list.createFirst'), exact: true }),

  // The story list's one app banner (components/ui/banner.tsx), an alert. A pushed App Settings
  // keeps the list mounted beneath it, so only a visible banner counts.
  appBanner: (page: Page): Locator => page.getByRole('alert').filter({ visible: true }),

  appBannerMessage: (page: Page, variant: AppBannerVariant): Locator =>
    home.appBanner(page).getByText(t(APP_BANNER[variant].message), { exact: true }),

  appBannerCta: (page: Page, variant: AppBannerVariant): Locator =>
    home.appBanner(page).getByRole('button', { name: t(APP_BANNER[variant].cta), exact: true }),
}
