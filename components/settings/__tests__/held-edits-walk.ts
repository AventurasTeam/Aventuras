import { act } from '@testing-library/react'
import { expect } from 'vitest'

export type Values = Readonly<Record<string, string>>

/** A section whose edits are held over stored values, as a walk drives it. */
export type WalkedSection = {
  /** What each field shows. */
  draft: () => Values
  /** Every edit held, one that would save the stored value included. */
  edits: () => Values
  edit: (field: string, value: string) => void
  reset: () => void
  render: (stored: Values, saving: boolean) => void
}

export type HeldEditsWalk = {
  fields: readonly string[]
  mount: (stored: Values) => WalkedSection
  /** What a Save writes for a value as typed. */
  savesAs: (value: string) => string
  /** Whether a Save may write a held edit that would save the stored value. */
  writesEveryEdit: boolean
}

type SaveOut = {
  /** The edits the user meant, and what the Save writes for them. */
  written: Record<string, string>
  /** Held edits that save the stored value, which the Save writes all the same. */
  besides: Record<string, string>
  editsAtStart: Values
}

const STEPS = 40

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Random keys, Saves, discards and writes from elsewhere, beside a plain model of what each means:
 * the row, what the screen last read of it, and per field one wish. A field without a wish follows
 * the screen. Typing makes one, unless the value saves what the screen has and the Save that is out
 * doesn't write the field; it ends once the row shows it.
 */
function walkOnce(seed: number, trace: string[], walk: HeldEditsWalk): void {
  const { fields, savesAs } = walk
  const next = random(seed)
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]
  const fresh = (field: string) => `${field}${Math.floor(next() * 3)}`

  let row: Values = Object.fromEntries(fields.map((field) => [field, `${field}0`]))
  let screen = row
  const wishes = new Map<string, string>()
  let out: SaveOut | null = null
  const section = walk.mount(screen)
  const render = () => section.render(screen, out !== null)

  const endFulfilledWishes = () => {
    for (const [field, wish] of wishes) {
      if (out !== null && field in out.written) continue
      if (savesAs(wish) === savesAs(screen[field])) wishes.delete(field)
    }
  }

  const type = () => {
    const field = pick(fields)
    const value = pick([
      screen[field],
      `${screen[field]} `,
      `${section.draft()[field]} `,
      fresh(field),
      `${fresh(field)} `,
    ])
    trace.push(`type ${field} "${value}"`)
    act(() => section.edit(field, value))
    wishes.set(field, value)
    endFulfilledWishes()
  }

  const writeElsewhere = () => {
    const field = pick(fields)
    row = { ...row, [field]: fresh(field) }
    const reread = next() < 0.6
    trace.push(`elsewhere ${field} "${row[field]}"${reread ? '' : ', not re-read'}`)
    if (!reread) return
    screen = row
    endFulfilledWishes()
    render()
  }

  const startSave = () => {
    const written = Object.fromEntries([...wishes].map(([field, wish]) => [field, savesAs(wish)]))
    const editsAtStart = section.edits()
    const noEdits = Object.entries(editsAtStart).filter(([field]) => !(field in written))
    const besides =
      walk.writesEveryEdit && next() < 0.5
        ? Object.fromEntries(noEdits.map(([field, value]) => [field, savesAs(value)]))
        : {}
    out = { written, besides, editsAtStart }
    const withAKey = next() < 0.15
    trace.push(`save ${Object.keys(written).join(' ')}${withAKey ? ', and in one act' : ''}`)
    act(() => {
      if (withAKey) type()
      render()
    })
  }

  const endSave = ({ written, besides, editsAtStart }: SaveOut) => {
    const end = pick(['re-read', 're-read', 'not re-read', 'failed'])
    const atOnce = next() < 0.25
    trace.push(`save ends ${end}${atOnce ? ', in one render' : ''}`)
    if (end !== 'failed') row = { ...row, ...besides, ...written }
    if (end === 're-read') {
      screen = row
      if (!atOnce) render()
    }
    // The session resets a section whose draft the Save left where it was.
    const isSaved = (field: string) => field in written || field in besides
    const unmoved =
      JSON.stringify(section.edits()) === JSON.stringify(editsAtStart) &&
      Object.keys(editsAtStart).every(isSaved)
    out = null
    render()
    if (end !== 'failed' && unmoved) {
      act(() => section.reset())
      wishes.clear()
    }
    endFulfilledWishes()
  }

  for (let step = 0; step < STEPS; step++) {
    const roll = next()
    if (roll < 0.45) type()
    else if (roll < 0.55) writeElsewhere()
    else if (out !== null) endSave(out)
    else if (roll < 0.6) {
      trace.push('discard')
      act(() => section.reset())
      wishes.clear()
    } else if (wishes.size > 0) startSave()

    const shown = section.draft()
    for (const field of fields)
      expect(savesAs(shown[field]), field).toBe(savesAs(wishes.get(field) ?? screen[field]))
    if (out !== null) continue
    const unsaved = fields.filter((field) => savesAs(shown[field]) !== savesAs(screen[field]))
    expect(unsaved).toEqual(fields.filter((field) => wishes.has(field)))
  }
}

/** The runs that lost an edit, made one up or wrote back an old value, each with its steps. */
export function failedWalks(runs: number, walk: HeldEditsWalk): string[] {
  const failures: string[] = []
  for (let seed = 1; seed <= runs; seed++) {
    const trace: string[] = []
    try {
      walkOnce(seed, trace, walk)
    } catch (e) {
      failures.push(`run ${seed}: ${trace.join('; ')}: ${(e as Error).message}`)
    }
  }
  return failures
}
