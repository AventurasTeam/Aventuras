import { expect, screen, waitFor } from 'storybook/test'

/** Checks a searchable list's selected `row` keeps its check inside its own padding. */
export async function expectCheckInside(row: HTMLElement): Promise<void> {
  const check = row.lastElementChild!
  await expect(check.tagName).toBe('svg')
  await waitFor(() => expect(check.getBoundingClientRect().width).toBeGreaterThan(0))
  const inner = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight)
  await expect(check.getBoundingClientRect().right).toBeLessThanOrEqual(inner + 0.5)
}

/** The open list's one selected row. */
export async function findSelectedOption(): Promise<HTMLElement> {
  return screen.findByRole('option', { selected: true })
}
