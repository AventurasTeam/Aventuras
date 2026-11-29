import type { AnyRulesModule } from './module'
import type { Rng, RulesActor, RulesMetadata } from './types'

/** An rng that throws exactly these d20 faces, in order. */
export function d20Faces(...faces: number[]): Rng {
  let i = 0
  return () => {
    const face = faces[i++]
    if (face === undefined) throw new Error('d20Faces ran out of faces')
    return (face - 1) / 20 + 0.001
  }
}

/** Fake modules use ids the app does not declare, so they are typed loosely on purpose. */
export function fakeModule(module: { id: string } & Record<string, unknown>): AnyRulesModule {
  return module as unknown as AnyRulesModule
}

export function actor(characterId: string, rules: RulesMetadata, name = characterId): RulesActor {
  return { characterId, name, rules }
}

/** Every subset of `modules` whose `requires` are all inside it. */
export function validSubsets(modules: readonly AnyRulesModule[]): AnyRulesModule[][] {
  const subsets: AnyRulesModule[][] = []
  for (let mask = 0; mask < 1 << modules.length; mask++) {
    const subset = modules.filter((_, i) => mask & (1 << i))
    const ids = new Set<string>(subset.map((m) => m.id))
    if (subset.every((m) => (m.requires ?? []).every((r) => ids.has(r)))) subsets.push(subset)
  }
  return subsets
}
