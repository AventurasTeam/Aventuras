import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The renderer and the preload declare the bridge in separate tsconfigs, so neither compiler sees
// the other's copy: a member added to one side typechecks against a `window.native` that lacks it.
const RENDERER = 'types/native.d.ts'
const PRELOAD = 'electron/native/types.ts'

describe('the two native bridge declarations stay in step', () => {
  it('keeps the preload copy verbatim inside the renderer copy', () => {
    const renderer = readFileSync(RENDERER, 'utf8')
    const preload = readFileSync(PRELOAD, 'utf8').trim()

    // Containment, not equality: the renderer copy adds a header note and the `declare global`
    // Window augmentation.
    expect(renderer, `${RENDERER} no longer holds ${PRELOAD} verbatim`).toContain(preload)
  })

  it('reads a preload copy that carries the bridge, its main-log record included', () => {
    // Guards the guard: a moved or emptied file would make the containment check vacuous.
    const preload = readFileSync(PRELOAD, 'utf8')
    expect(preload).toContain('export type NativeApi = {')
    expect(preload).toContain('export type MainLogRecord = {')
    expect(preload).toContain('onMainLog(cb: (record: MainLogRecord) => void): () => void')
  })
})
