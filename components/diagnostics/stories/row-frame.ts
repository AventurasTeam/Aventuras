import { expect, userEvent, waitFor } from 'storybook/test'

// Play helpers over what a row draws.

export const box = (element: Element) => element.getBoundingClientRect()
export const spread = (values: number[]) => Math.max(...values) - Math.min(...values)

export function centre(element: Element): number {
  const { left, width } = box(element)
  return left + width / 2
}

function centreY(element: Element): number {
  const { top, height } = box(element)
  return top + height / 2
}

export const isBefore = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

/** Degrees the chevron's column is turned. */
export function chevronTurn(trigger: HTMLElement): number {
  const column = trigger.querySelector('svg')?.parentElement
  if (column == null) throw new Error('No chevron')
  const { a, b } = new DOMMatrix(getComputedStyle(column).transform)
  return Math.round((Math.atan2(b, a) * 180) / Math.PI)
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

type OpenRowColours = {
  header: string
  hovered: string
  pressed: string
  body: string
  rule: string
  primary: string
  secondary: string
  muted: string
}

export const OPEN_ROW_LIGHT: OpenRowColours = {
  header: '#e2e2e2',
  hovered: '#c8c8c8',
  pressed: '#b7b7b7',
  body: '#ffffff',
  rule: 'rgb(228, 228, 231)',
  primary: 'rgb(10, 10, 10)',
  secondary: 'rgb(82, 82, 82)',
  muted: 'rgb(113, 113, 122)',
}

export const OPEN_ROW_DARK: OpenRowColours = {
  header: '#2a2b2c',
  hovered: '#3a3b3c',
  pressed: '#464748',
  body: '#18191b',
  rule: 'rgb(39, 39, 42)',
  primary: 'rgb(245, 245, 245)',
  secondary: 'rgb(161, 161, 170)',
  muted: 'rgb(113, 113, 122)',
}

/** How far the colour painted at a point is from `hex`, over every background from the page up. */
function paintGap(x: number, y: number, hex: string): number {
  const hit = document.elementFromPoint(x, y)
  if (hit === null) throw new Error(`Nothing is drawn at ${x},${y}`)
  const layers: string[] = []
  for (let at: Element | null = hit; at !== null; at = at.parentElement) {
    layers.unshift(getComputedStyle(at).backgroundColor)
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const paint = canvas.getContext('2d')
  if (paint === null) throw new Error('No canvas')
  for (const layer of ['white', ...layers]) {
    paint.fillStyle = layer
    paint.fillRect(0, 0, 1, 1)
  }
  const painted = paint.getImageData(0, 0, 1, 1).data
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return Math.max(...channels.map((channel, index) => Math.abs(channel - painted[index]!)))
}

/** Within what a canvas loses rounding each translucent layer to eight bits. */
const expectPainted = (x: number, y: number, hex: string) =>
  expect(paintGap(x, y, hex)).toBeLessThanOrEqual(2)

/** The background the stylesheets give `element` under a pointer state no play can bring about. */
function backgroundUnder(element: Element, state: ':hover' | ':active'): string {
  const found: string[] = []
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (
          rule.selectorText.endsWith(state) &&
          element.matches(rule.selectorText.slice(0, -state.length)) &&
          rule.style.backgroundColor !== ''
        ) {
          found.push(rule.style.backgroundColor)
        }
      } else if (rule instanceof CSSGroupingRule) walk(rule.cssRules)
    }
  }
  for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules)
  return found.at(-1) ?? 'transparent'
}

const inkOf = (element: Element) =>
  element instanceof SVGElement
    ? getComputedStyle(element.querySelector('path')!).stroke
    : getComputedStyle(element).color

/** Where a cell's text is drawn, from its row's corner, and in what type. */
function drawnIn(row: HTMLElement, element: Element): string {
  const { left, top, width, height } = box(element)
  const { fontFamily, fontSize, fontStyle, fontWeight } = getComputedStyle(element)
  const place = [left - box(row).left, top - box(row).top, width, height]
  return `${place.map((at) => at.toFixed(1)).join()} ${fontSize} ${fontWeight} ${fontStyle} ${fontFamily}`
}

type OpenRow = {
  row: HTMLElement
  trigger: HTMLElement
  colours: OpenRowColours
  /** Text on the header's own surface, found anew each time, by the tone it has while closed. */
  text: { muted?: (() => HTMLElement)[]; secondary?: (() => HTMLElement)[] }
  /** Labels of filled chips, which keep the chip's own colour. */
  filled?: () => HTMLElement[]
  /** Marks painted in the muted tone, which follow the header as the text does. */
  marks?: () => HTMLElement[]
}

/**
 * Moves the browser's own pointer off the rows. It stays where another file's play left it, and a
 * row that moves under it takes the hover tint.
 */
export async function parkPointer(): Promise<void> {
  // Only Vitest can move it.
  const browser = await import('vitest/browser').catch(() => null)
  if (browser === null) return
  const corner = document.createElement('div')
  corner.style.cssText = 'position: fixed; right: 0; bottom: 0; width: 2px; height: 2px'
  document.body.append(corner)
  await browser.userEvent.hover(corner)
  corner.remove()
}

/** A closed row paints nothing of its own. Computed: a light page is as white as `bg-raised`. */
export async function expectUnpainted(row: HTMLElement, trigger: HTMLElement): Promise<void> {
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await parkPointer()
  for (const layer of [row, trigger.parentElement!, trigger]) {
    // The hover tint fades out.
    await waitFor(() => expect(getComputedStyle(layer).backgroundColor).toBe('rgba(0, 0, 0, 0)'))
  }
}

/**
 * Opens a closed row: its header goes on the tint in primary text, a rule across the row under it
 * and the body on the raised surface, with nothing in the header moved.
 */
export async function expectRowOpens({ row, trigger, colours, text, filled, marks }: OpenRow) {
  const { muted = [], secondary = [] } = text
  const cells = [...muted, ...secondary]
  const chevron = trigger.querySelector('svg')!
  const header = trigger.parentElement!
  const labels = filled ?? (() => [])
  const paints = () => (marks?.() ?? []).map((mark) => getComputedStyle(mark).backgroundColor)

  await expectUnpainted(row, trigger)
  for (const find of muted) await expect(inkOf(find())).toBe(colours.muted)
  for (const find of secondary) await expect(inkOf(find())).toBe(colours.secondary)
  await expect(inkOf(chevron)).toBe(colours.muted)
  for (const paint of paints()) await expect(paint).toBe(colours.muted)
  const closed = {
    places: cells.map((find) => drawnIn(row, find())),
    labels: labels().map(inkOf),
    height: box(header).height,
  }

  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'), { timeout: 5000 })

  for (const find of cells) await expect(inkOf(find())).toBe(colours.primary)
  await expect(inkOf(chevron)).toBe(colours.primary)
  for (const paint of paints()) await expect(paint).toBe(colours.primary)
  await expect(labels().map(inkOf)).toEqual(closed.labels)
  await expect(cells.map((find) => drawnIn(row, find()))).toEqual(closed.places)
  await expect(box(header).height).toBe(closed.height)

  const { left, right, bottom, top } = box(row)
  const line = box(header).bottom
  await expectPainted(left + 3, top + 3, colours.header)
  // Past the trigger, at the chip's side.
  await expectPainted(right - 3, top + 3, colours.header)
  for (const y of [line + 3, bottom - 4]) {
    await expectPainted(left + 3, y, colours.body)
    await expectPainted(right - 3, y, colours.body)
  }
  const body = header.nextElementSibling!
  await expect([box(body).left, box(body).right, box(body).top]).toEqual([left, right, line])
  await expect(getComputedStyle(body).borderTopWidth).toBe('1px')
  await expect(getComputedStyle(body).borderTopColor).toBe(colours.rule)

  trigger.style.transition = 'none'
  for (const [state, colour] of [
    [':hover', colours.hovered],
    [':active', colours.pressed],
  ] as const) {
    trigger.style.backgroundColor = backgroundUnder(trigger, state)
    await expectPainted(left + 3, top + 3, colour)
  }
  trigger.style.backgroundColor = ''
  // Read before the transition is back, or the trigger fades out of the colour just taken away.
  await expect(getComputedStyle(trigger).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  trigger.style.transition = ''
}

/** A row that is all one press: bare at rest, on `tinted` under a pointer. */
export async function expectHoverTint(
  row: HTMLElement,
  press: HTMLElement,
  tinted: string,
): Promise<void> {
  await parkPointer()
  for (const layer of [row, press]) {
    await waitFor(() => expect(getComputedStyle(layer).backgroundColor).toBe('rgba(0, 0, 0, 0)'))
  }
  press.style.transition = 'none'
  press.style.backgroundColor = backgroundUnder(press, ':hover')
  const { left, right, top, bottom } = box(row)
  await expectPainted(left + 3, top + 3, tinted)
  await expectPainted(right - 3, bottom - 4, tinted)
  press.style.backgroundColor = ''
  // Read before the transition is back, or the press fades out of the colour just taken away.
  await expect(getComputedStyle(press).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  press.style.transition = ''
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

/** Under a larger font size, as Android scales text and no column, a cell still takes one line. */
export async function expectOneLineAtFontScale(
  scale: number,
  cells: HTMLElement[],
  end: HTMLElement,
): Promise<void> {
  for (const cell of cells) {
    const { fontSize, lineHeight } = getComputedStyle(cell)
    cell.style.fontSize = `${parseFloat(fontSize) * scale}px`
    cell.style.lineHeight = `${parseFloat(lineHeight) * scale}px`
  }
  for (const [index, cell] of cells.entries()) {
    await expect(textLines(cell)).toBe(1)
    await expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
    await expect(box(cell).right).toBeLessThanOrEqual(box(cells[index + 1] ?? end).left)
  }
}

/** Every text of a row at a larger font size, its chips' and its hidden ones included. */
export function scaleTexts(row: HTMLElement, scale: number): void {
  const leaves = Array.from(row.querySelectorAll<HTMLElement>('*')).filter((element) =>
    Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE),
  )
  const sizes = leaves.map((leaf) => {
    const { fontSize, lineHeight } = getComputedStyle(leaf)
    return [parseFloat(fontSize) * scale, parseFloat(lineHeight) * scale] as const
  })
  for (const [index, leaf] of leaves.entries()) {
    leaf.style.fontSize = `${sizes[index]![0]}px`
    leaf.style.lineHeight = `${sizes[index]![1]}px`
  }
}

/** Cells with no room beside the chip go to a line under it, whole; the count of lines they take. */
export async function expectCellsClearTheChip(
  row: HTMLElement,
  cells: HTMLElement[],
  chip: HTMLElement,
  secondLine: HTMLElement,
): Promise<number> {
  await expect(box(chip).right).toBeLessThanOrEqual(box(row).right)
  for (const cell of cells) {
    const { left, right, top, bottom } = box(cell)
    await expect(right <= box(chip).left || top >= box(chip).bottom).toBe(true)
    await expect(left).toBeGreaterThanOrEqual(box(row).left)
    await expect(right).toBeLessThanOrEqual(box(row).right)
    await expect(textLines(cell)).toBeLessThanOrEqual(1)
    await expect(bottom).toBeLessThanOrEqual(box(secondLine).top)
  }
  return new Set(cells.map((cell) => Math.round(centreY(cell)))).size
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
  await expect(inset).toBeLessThanOrEqual(12)
  await expect(box(secondLine).left - rowBox.left).toBeCloseTo(inset, 0)
  await expect(rowBox.right - box(secondLine).right).toBeCloseTo(inset, 0)
  await expect(rowBox.right - chipBox.right).toBeCloseTo(inset, 0)

  for (const [index, cell] of cells.entries()) {
    const next = cells[index + 1]
    await expect(box(cell).right).toBeLessThanOrEqual(next ? box(next).left : chipBox.left)
    await expect(textLines(cell)).toBeLessThanOrEqual(1)
    await expect(box(cell).bottom).toBeLessThanOrEqual(box(secondLine).top)
  }
  const firstLine = box(cells[0]!)
  const midLine = firstLine.top + firstLine.height / 2
  await expect(Math.abs(chipBox.top + chipBox.height / 2 - midLine)).toBeLessThan(1)
  await expect(box(secondLine).top).toBeGreaterThanOrEqual(chipBox.bottom)
  await expect(rowBox.right).toBeLessThanOrEqual(window.innerWidth)
}
