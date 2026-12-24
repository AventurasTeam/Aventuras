import { expect } from 'storybook/test'

// Play helpers over what a row draws, shared by the two rows' stories.

export const box = (element: Element) => element.getBoundingClientRect()
export const spread = (values: number[]) => Math.max(...values) - Math.min(...values)

export function centre(element: Element): number {
  const { left, width } = box(element)
  return left + width / 2
}

/** A chip's text, centred and clear of the chip's own `inset`: its border and padding, in px. */
export async function expectCentredInChip(
  text: HTMLElement,
  chip: HTMLElement,
  inset: number,
): Promise<void> {
  await expect(Math.abs(centre(text) - centre(chip))).toBeLessThan(0.5)
  await expect(box(text).left - box(chip).left).toBeGreaterThanOrEqual(inset)
  await expect(box(chip).right - box(text).right).toBeGreaterThanOrEqual(inset)
}

/** The colour painted at a point: the nearest filled background behind what a press there hits. */
export function surfaceAt(x: number, y: number): string {
  for (let at = document.elementFromPoint(x, y); at !== null; at = at.parentElement) {
    const { backgroundColor } = getComputedStyle(at)
    if (backgroundColor !== 'rgba(0, 0, 0, 0)') return backgroundColor
  }
  return 'none'
}

/** How many lines an element's text takes; a cell too narrow for its text breaks it mid-word. */
function textLines(element: Element): number {
  const tops = new Set<number>()
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    const range = document.createRange()
    range.selectNodeContents(text)
    for (const { top } of Array.from(range.getClientRects())) tops.add(Math.round(top))
  }
  return tops.size
}

type PhoneFrame = {
  row: HTMLElement
  press: HTMLElement
  /** The first line's cells, in order. */
  cells: HTMLElement[]
  secondLine: HTMLElement
  chip: HTMLElement
  /** False for the empty placeholder, which leaves its spot to the press. */
  chipPresses: boolean
}

/** The press is the whole row, its second line spans it, and the chip sits on the first line's end. */
export async function expectPhoneFrame({
  row,
  press,
  cells,
  secondLine,
  chip,
  chipPresses,
}: PhoneFrame): Promise<void> {
  const [rowBox, chipBox] = [box(row), box(chip)]
  await expect(press.contains(chip)).toBe(false)

  const inChip = (x: number, y: number) =>
    x > chipBox.left && x < chipBox.right && y > chipBox.top && y < chipBox.bottom
  const missed: string[] = []
  for (let x = rowBox.left + 2; x < rowBox.right; x += 6) {
    for (let y = rowBox.top + 2; y < rowBox.bottom - 1; y += 6) {
      const target = chipPresses && inChip(x, y) ? chip : press
      if (!target.contains(document.elementFromPoint(x, y))) {
        missed.push(`${Math.round(x - rowBox.left)},${Math.round(y - rowBox.top)}`)
      }
    }
  }
  await expect(missed).toEqual([])

  const inset = box(cells[0]!).left - rowBox.left
  await expect(box(secondLine).left - rowBox.left).toBeCloseTo(inset, 0)
  await expect(rowBox.right - box(secondLine).right).toBeCloseTo(inset, 0)
  await expect(rowBox.right - chipBox.right).toBeCloseTo(inset, 0)

  for (const [index, cell] of cells.entries()) {
    const next = cells[index + 1]
    await expect(box(cell).right).toBeLessThanOrEqual(next ? box(next).left : chipBox.left)
    await expect(textLines(cell)).toBeLessThanOrEqual(1)
  }
  const firstLine = box(cells[0]!)
  const midLine = firstLine.top + firstLine.height / 2
  await expect(Math.abs(chipBox.top + chipBox.height / 2 - midLine)).toBeLessThan(1)
  await expect(box(secondLine).top).toBeGreaterThanOrEqual(chipBox.bottom)
  await expect(rowBox.right).toBeLessThanOrEqual(window.innerWidth)
}
