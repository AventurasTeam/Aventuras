import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  definePipeline,
  runPipeline,
  type PhaseContext,
  type PhaseFn,
  type PhaseResult,
  type PreflightSnapshot,
  type ResolverInput,
} from '@/lib/pipeline'
import { appSettingsStore, hydrateAppSettings, type AppSettingsSnapshot } from '@/lib/stores'

import { expectRan, makeHarness, resetSingletons } from './harness'

const base = { affordance: 'invisible', gateBehavior: 'hard-gate', concurrencyPolicy: {} } as const

// One provider under `apiKey`: the key is what a test reads back to tell two snapshots apart.
function keyed(apiKey: string) {
  return {
    providers: [
      {
        id: 'prov-1',
        type: 'openai-compatible',
        displayName: 'Local',
        apiKey,
        endpoint: 'http://x/v1',
        favoriteModelIds: [],
      },
    ],
    profiles: [],
    assignments: {},
    defaultProviderId: 'prov-1',
    diagnostics: { enabled: false, debug_level_enabled: false },
  }
}

// A real write: hydrate re-parses the edited live settings and registers their keys.
async function rewrite(
  edit: (settings: AppSettingsSnapshot) => AppSettingsSnapshot,
): Promise<void> {
  const result = await hydrateAppSettings(async () => edit(appSettingsStore.getAppSettings()))
  if (result.status !== 'ok') throw new Error(`settings write refused: ${result.error}`)
}

const rekey =
  (apiKey: string) =>
  (settings: AppSettingsSnapshot): AppSettingsSnapshot => ({
    ...settings,
    providers: settings.providers.map((provider) => ({ ...provider, apiKey })),
  })

const keyOf = (snapshot: PreflightSnapshot | undefined): string | undefined =>
  snapshot?.appSettings.providers[0]?.apiKey

// Pre-flight hands a `when` predicate the very snapshot it validates; false skips the resolve.
function preflightProbe(into: PreflightSnapshot[]): ResolverInput {
  return {
    target: 'narrative',
    when: (snapshot) => {
      into.push(snapshot)
      return false
    },
  }
}

function recording(into: PreflightSnapshot[], then?: () => Promise<void>): PhaseFn {
  return async function* (phase: PhaseContext): AsyncGenerator<never, PhaseResult> {
    into.push(phase.runSettings)
    await then?.()
    return { status: 'completed' }
  }
}

describe("a run's settings snapshot", () => {
  beforeEach(() => resetSingletons())
  afterEach(() => resetSingletons())

  it('hands every phase, both branches of a parallel node included, the object pre-flight validated', async () => {
    const { ctx } = await makeHarness()
    const validated: PreflightSnapshot[] = []
    const seen: PreflightSnapshot[] = []
    definePipeline({
      kind: 'snapshot-shared',
      phases: [
        { name: 'first', run: recording(seen), resolves: [preflightProbe(validated)] },
        { name: 'second', run: recording(seen) },
        {
          name: 'group',
          parallel: [
            { name: 'left', run: recording(seen) },
            { name: 'right', run: recording(seen) },
          ],
        },
      ],
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-shared', ctx)).outcome).toBe('completed')

    expect(validated).toHaveLength(1)
    expect(seen).toHaveLength(4)
    for (const snapshot of seen) expect(snapshot).toBe(validated[0])
  })

  it("keeps a write made during the first phase out of the second phase's snapshot", async () => {
    const { ctx } = await makeHarness()
    expect(await hydrateAppSettings(async () => keyed('sk-before'))).toEqual({ status: 'ok' })
    const seen: PreflightSnapshot[] = []
    definePipeline({
      kind: 'snapshot-mid-run-write',
      phases: [
        { name: 'writes', run: recording(seen, () => rewrite(rekey('sk-after'))) },
        { name: 'reads', run: recording(seen) },
      ],
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-mid-run-write', ctx)).outcome).toBe('completed')

    expect(appSettingsStore.getAppSettings().providers[0]?.apiKey).toBe('sk-after')
    expect(seen).toHaveLength(2)
    expect(seen[1]).toBe(seen[0])
    expect(keyOf(seen[1])).toBe('sk-before')
  })

  it("gives a chained successor's phases the snapshot its own pre-flight took after its origin wrote", async () => {
    const { ctx } = await makeHarness()
    expect(await hydrateAppSettings(async () => keyed('sk-origin'))).toEqual({ status: 'ok' })
    const validated: PreflightSnapshot[] = []
    const origin: PreflightSnapshot[] = []
    const successor: PreflightSnapshot[] = []
    definePipeline({
      kind: 'snapshot-successor',
      phases: [
        {
          name: 'successor-phase',
          run: recording(successor),
          resolves: [preflightProbe(validated)],
        },
      ],
      ...base,
    })
    definePipeline({
      kind: 'snapshot-origin',
      phases: [
        {
          name: 'origin-phase',
          run: recording(origin, () => rewrite(rekey('sk-successor'))),
          resolves: [preflightProbe(validated)],
        },
      ],
      chainsTo: () => 'snapshot-successor',
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-origin', ctx)).outcome).toBe('completed')

    expect(validated).toHaveLength(2)
    expect(origin).toHaveLength(1)
    expect(successor).toHaveLength(1)
    expect(origin[0]).toBe(validated[0])
    expect(successor[0]).toBe(validated[1])
    expect(keyOf(origin[0])).toBe('sk-origin')
    expect(keyOf(successor[0])).toBe('sk-successor')
  })
})
