import { afterEach, describe, expect, it } from 'vitest'

import { corruptInstalledModel, installedModel } from './__tests__/installed-fixtures'
import { getCatalogEntry } from './catalog'
import { findInstallCollision } from './install-collision'
import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from './local/removal-mark'

afterEach(() => {
  __resetRemovalMarksForTest()
})

describe('findInstallCollision', () => {
  it('names the catalog entry an id matches in other casing', () => {
    const entry = getCatalogEntry('Xenova/all-MiniLM-L6-v2')

    expect(findInstallCollision('xenova/ALL-minilm-l6-v2', [])).toEqual({ kind: 'catalog', entry })
  })

  it('refuses an installed id in other casing as installed', () => {
    expect(
      findInstallCollision('ACME/Tiny-Embedder', [installedModel('acme/tiny-embedder')]),
    ).toEqual({ kind: 'installed' })
  })

  it("refuses a damaged install's id as installed", () => {
    expect(
      findInstallCollision('acme/tiny-embedder', [corruptInstalledModel('acme--tiny-embedder')]),
    ).toEqual({ kind: 'installed' })
  })

  it('refuses an id under the removal mark as installed, though the listing no longer holds it', () => {
    const mark = tryMarkLocalModelForRemoval('acme/tiny-embedder')
    if (!mark.ok) throw new Error(`expected the mark, got ${mark.reason}`)

    expect(findInstallCollision('Acme/Tiny-Embedder', [])).toEqual({ kind: 'installed' })
  })

  it('reports an installed curated model as installed, not as its catalog entry', () => {
    expect(
      findInstallCollision('Xenova/all-MiniLM-L6-v2', [installedModel('Xenova/all-MiniLM-L6-v2')]),
    ).toEqual({ kind: 'installed' })
  })

  it('lets through an id nothing holds', () => {
    expect(
      findInstallCollision('acme/tiny-embedder', [installedModel('acme/other-embedder')]),
    ).toBeNull()
  })
})
