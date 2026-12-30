import type { CDPSession, Page } from '@playwright/test'

type HistoryButton = 'back' | 'forward'
type PressHalf = 'mousePressed' | 'mouseReleased'

const send = (cdp: CDPSession, button: HistoryButton, type: PressHalf) =>
  cdp.send('Input.dispatchMouseEvent', { type, x: 20, y: 20, button, clickCount: 1 })

/**
 * Presses and releases a mouse history button through CDP, at (20, 20). Electron pops history on
 * the button's mouseup, and only the button itself takes that path (page.goBack() drives history
 * directly), so CDP sends the press as the hardware does.
 */
export async function mouseButton(page: Page, button: HistoryButton): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['mousePressed', 'mouseReleased'] as const) await send(cdp, button, type)
  await cdp.detach()
}

/** Two presses with no wait between them, as a worn switch sends: neither waits for an answer. */
export async function mouseButtonTwice(page: Page, button: HistoryButton): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const halves = ['mousePressed', 'mouseReleased', 'mousePressed', 'mouseReleased'] as const
  await Promise.all(halves.map((type) => send(cdp, button, type)))
  await cdp.detach()
}
