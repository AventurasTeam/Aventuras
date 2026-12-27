import type { Page } from '@playwright/test'

/**
 * Presses and releases a mouse history button through CDP, at (20, 20). Electron pops history on
 * the button's mouseup, and only the button itself takes that path (page.goBack() drives history
 * directly), so CDP sends the press as the hardware does.
 */
export async function mouseButton(page: Page, button: 'back' | 'forward'): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['mousePressed', 'mouseReleased'] as const)
    await cdp.send('Input.dispatchMouseEvent', { type, x: 20, y: 20, button, clickCount: 1 })
  await cdp.detach()
}
