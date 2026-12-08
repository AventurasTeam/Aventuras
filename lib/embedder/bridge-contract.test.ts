import { readFileSync } from 'node:fs'

import { describe, expect, expectTypeOf, it } from 'vitest'

import type { EmbedderPersistInstallArgs } from '@/types/embedder-bridge'

const RENDERER_COPY = 'types/embedder-bridge.d.ts'
const MAIN_COPY = 'electron/embedder/types.ts'

// The contract is written twice because electron/tsconfig.json is a separate
// compile unit (rootDir electron/, no path aliases): main cannot import types/.
describe('embedder bridge contract', () => {
  it('keeps the main-process copy verbatim inside the renderer copy', () => {
    const renderer = readFileSync(RENDERER_COPY, 'utf8')
    const main = readFileSync(MAIN_COPY, 'utf8').trim()

    // Containment, not equality: the renderer copy adds a header note and the
    // `declare global` Window augmentation. Shared types must match verbatim.
    expect(renderer).toContain(main)
  })

  // Checked by the typecheck, not at run time.
  it('ties an install commit’s attestation, manifest and license text to one source', () => {
    type From<S extends EmbedderPersistInstallArgs['source']> = Extract<
      EmbedderPersistInstallArgs,
      { source: S }
    >
    type Replace<T, K extends keyof T, V> = Omit<T, K> & Record<K, V>

    expectTypeOf<From<'catalog'>>().toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'catalog'>, 'licenseText', null>
    >().not.toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'hf-id'>, 'licenseText', null>
    >().not.toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'custom-import'>, 'licenseText', string>
    >().not.toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'custom-import'>, 'manifest', From<'hf-id'>['manifest']>
    >().not.toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'catalog'>, 'attestation', From<'hf-id'>['attestation']>
    >().not.toExtend<EmbedderPersistInstallArgs>()
    expectTypeOf<
      Replace<From<'catalog'>, 'source', 'hf-id'>
    >().not.toExtend<EmbedderPersistInstallArgs>()
  })

  it('reads two files that actually exist and carry the contract', () => {
    // Guards the guard: a moved file would make the containment check vacuous.
    const main = readFileSync(MAIN_COPY, 'utf8')
    expect(main).toContain('EmbedderErrorEnvelope')
    expect(main).toContain('cancelEmbed')
    expect(main.length).toBeGreaterThan(500)
  })
})
