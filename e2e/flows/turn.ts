import { expect, type Page } from '@playwright/test'

import { reader } from '../locators/reader'

// Send returning is the turn's terminal, not the reply rendering: the composer swaps Send →
// Cancel while the turn's pipeline holds a phase, and a settings save during a hard-gate run is
// rejected with `generation in flight`. isGenerating counts turn runs only: a pass or a close the
// turn chains to holds the gate past this, so a spec whose turn owes one waits on the gate itself.
export async function waitForTurnTerminal(page: Page): Promise<void> {
  await expect(reader.send(page)).toBeVisible({ timeout: 30_000 })
}

export async function takeTurn(page: Page, action: string, marker: string): Promise<void> {
  await reader.composer(page).fill(action)
  await reader.send(page).click()
  await expect(page.getByText(marker, { exact: false })).toBeVisible({ timeout: 30_000 })
  await waitForTurnTerminal(page)
}
