import type { Locator, Page } from '@playwright/test'

import type { OnboardingProviderType } from '@/lib/actions'

import { escapeRegExp, t } from '../harness/i18n'

// The wizard's controls (components/onboarding/), resolved through the `onboarding` namespace and
// App Settings' type names (docs/testing.md → Selector strategy, Tier 2). One table, so a renamed
// key changes once.
const COPY = {
  progress: 'onboarding:shell.progress',
  next: 'onboarding:shell.next',
  back: 'onboarding:shell.back',
  finish: 'onboarding:shell.finish',
  skip: 'onboarding:shell.skip',
  otherProviders: 'onboarding:providerType.otherProviders',
  apiKey: 'onboarding:providerConfig.apiKey',
  endpoint: 'onboarding:providerConfig.endpoint',
  test: 'onboarding:providerConfig.test',
  testFailedCompatible: 'onboarding:providerConfig.testFailedCompatible',
  unreachable: 'onboarding:providerConfig.unreachable',
  retry: 'onboarding:providerConfig.retry',
  embedderSelect: 'onboarding:embedder.selectLabel',
  advancedSetup: 'onboarding:embedder.advancedSetup',
} as const

// A key the locale lacks resolves to itself, so a locator built on it would time out reading as a
// product bug; it fails here instead, naming the key.
function knownCopy(key: string, options?: Record<string, unknown>): string {
  const text = t(key, options)
  if (text === key || text === key.slice(key.indexOf(':') + 1)) {
    throw new Error(`${key} is not in locales/en: no control carries that name`)
  }
  return text
}

const button = (page: Page, key: string): Locator =>
  page.getByRole('button', { name: knownCopy(key), exact: true })

// A link-styled exit may take the `button` or the `link` role; either finds it.
const exitLink = (page: Page, key: string): Locator => {
  const name = knownCopy(key)
  return page
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('link', { name, exact: true }))
}

const typeName = (type: OnboardingProviderType): string =>
  knownCopy(`settings:providers.types.${type}`)

export const onboarding = {
  /** The progress line, "Step N of 4" (`onboarding:shell.progress`). */
  progress: (page: Page, step: 1 | 2 | 3 | 4): Locator => {
    const text = knownCopy(COPY.progress, { step })
    // Text under the dots, or the dots' own label: either carries the line.
    return page
      .getByText(text, { exact: true })
      .or(page.getByLabel(text, { exact: true }))
      .first()
  },
  next: (page: Page): Locator => button(page, COPY.next),
  back: (page: Page): Locator => button(page, COPY.back),
  finish: (page: Page): Locator => button(page, COPY.finish),
  skip: (page: Page): Locator => button(page, COPY.skip),
  // Step 2's radio cards: a radio's name is its label then its description, so the match is
  // anchored at the type's name.
  providerType: (page: Page, type: OnboardingProviderType): Locator =>
    page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(typeName(type))}`) }),
  // A secure input has no role, so its label finds it; the endpoint's the same way.
  apiKey: (page: Page): Locator => page.getByLabel(knownCopy(COPY.apiKey), { exact: true }),
  endpoint: (page: Page): Locator => page.getByLabel(knownCopy(COPY.endpoint), { exact: true }),
  testConnection: (page: Page): Locator => button(page, COPY.test),
  // Step 3's result line sits in a status region, beside the toasts' own.
  testFailedCompatible: (page: Page): Locator =>
    page.getByRole('status').getByText(knownCopy(COPY.testFailedCompatible), { exact: true }),
  // Step 3's `Next` failure: the step's alert region, not the shell's (both always mounted).
  checkUnreachable: (page: Page, type: OnboardingProviderType): Locator =>
    page
      .getByRole('alert')
      .getByText(knownCopy(COPY.unreachable, { provider: typeName(type) }), { exact: true }),
  retry: (page: Page): Locator => button(page, COPY.retry),
  // A dropdown Select is named by its label whatever its value (select.tsx).
  embedderSelect: (page: Page): Locator => button(page, COPY.embedderSelect),
  otherProviders: (page: Page): Locator => exitLink(page, COPY.otherProviders),
  advancedSetup: (page: Page): Locator => exitLink(page, COPY.advancedSetup),
}
