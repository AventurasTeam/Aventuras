import { describe, expect, it } from 'vitest'

import { CORE_LOCAL_FILES as MAIN_CORE_LOCAL_FILES } from '@/electron/embedder/core-files'

import { CORE_LOCAL_FILES } from './installed'

// electron/ and lib/ share no imports, so main validates manifests against its own copy.
describe('CORE_LOCAL_FILES lockstep', () => {
  it("keeps main's copy identical to lib/embedder's, order included", () => {
    expect([...MAIN_CORE_LOCAL_FILES]).toEqual([...CORE_LOCAL_FILES])
  })
})
