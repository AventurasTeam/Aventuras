import { expect, type Page } from '@playwright/test'

import type { OnboardingProviderType } from '@/lib/actions'

import { onboarding } from '../locators/onboarding'

// The steps are one route, so a step is told by its progress line, never the URL.
const STEP_TIMEOUT_MS = 30_000
// Step 3's `Next` waits on the model list and, on a native pick, the key check: 30 s bounds each.
const CHECK_TIMEOUT_MS = 40_000

/** Step 1 → Step 2 with Step 1's values as they stand; its `Next` writes them. */
export async function passBasics(page: Page): Promise<void> {
  await expect(onboarding.progress(page, 1)).toBeVisible({ timeout: STEP_TIMEOUT_MS })
  await onboarding.next(page).click()
  await expect(onboarding.progress(page, 2)).toBeVisible({ timeout: STEP_TIMEOUT_MS })
}

/** Step 2 → Step 3 on the given type. */
export async function pickProviderType(page: Page, type: OnboardingProviderType): Promise<void> {
  await expect(onboarding.progress(page, 2)).toBeVisible({ timeout: STEP_TIMEOUT_MS })
  await onboarding.providerType(page, type).click()
  await onboarding.next(page).click()
  await expect(onboarding.progress(page, 3)).toBeVisible({ timeout: STEP_TIMEOUT_MS })
}

async function passProviderCheck(page: Page): Promise<void> {
  await onboarding.next(page).click()
  await expect(onboarding.progress(page, 4)).toBeVisible({ timeout: CHECK_TIMEOUT_MS })
}

/**
 * Step 2 → Step 4: picks the type, types the given fields on Step 3 and presses its `Next`. For a
 * pick that advances: a native one whose list and key check out, or any OpenAI-compatible one.
 */
export async function configureProvider(
  page: Page,
  pick:
    | { type: Exclude<OnboardingProviderType, 'openai-compatible'>; apiKey?: string }
    | { type: 'openai-compatible'; apiKey?: string; endpoint: string },
): Promise<void> {
  await pickProviderType(page, pick.type)
  if (pick.type === 'openai-compatible') await onboarding.endpoint(page).fill(pick.endpoint)
  if (pick.apiKey !== undefined) await onboarding.apiKey(page).fill(pick.apiKey)
  await passProviderCheck(page)
}
