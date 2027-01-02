import { describe, expect, it } from 'vitest'

import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { DEFAULT_NARRATIVE_PROFILE_ID, DEFAULT_SUGGESTION_CATEGORIES, type Entity } from '@/lib/db'
import { BUNDLED_PACK_ID } from '@/lib/prompts'
import {
  appSettingsStore,
  cancelStoryRuns,
  entitiesStore,
  generationStore,
  interruptMemoryRuns,
  isHeadReversalBlocked,
  isStoryBusy,
  leadPickerStore,
  navigationStore,
  recoveryReportStore,
  resetAllStores,
  selectMemoryRun,
  storiesStore,
  type RunState,
} from '@/lib/stores'

// Each store is exposed as its own namespace off the lib/stores index. A deep
// import of a raw handle is asserted by public-api-surfaces.test.ts (boundaries
// lint) and public-api.typecheck.ts.
describe('lib/stores public surface', () => {
  it('exposes the generation selector + mutators', () => {
    expect(typeof generationStore.useGeneration).toBe('function')
    expect(typeof generationStore.startRun).toBe('function')
    expect(typeof generationStore.finishRun).toBe('function')
    expect(typeof generationStore.abortRun).toBe('function')
    expect(typeof generationStore.isHeadReversalBlocked).toBe('function')
  })

  it('exposes the memory-run selector', () => {
    expect(typeof selectMemoryRun).toBe('function')
  })

  it('exposes the deferral and interrupt helpers', () => {
    expect(typeof cancelStoryRuns).toBe('function')
    expect(typeof interruptMemoryRuns).toBe('function')
    expect(typeof isHeadReversalBlocked).toBe('function')
    expect(typeof isStoryBusy).toBe('function')
  })

  it('exposes the app-settings read-model selectors + the saved-flags mutator', () => {
    expect(typeof appSettingsStore.useAppSettings).toBe('function')
    expect(typeof appSettingsStore.getAppSettings).toBe('function')
    expect(typeof appSettingsStore.applyDiagnostics).toBe('function')
  })

  it('exposes the navigation selectors + mutators', () => {
    expect(typeof navigationStore.useNavigation).toBe('function')
    expect(typeof navigationStore.setCurrentStory).toBe('function')
    expect(typeof navigationStore.setCurrentBranch).toBe('function')
  })

  it('exposes the entities selectors', () => {
    expect(typeof entitiesStore.useEntities).toBe('function')
    expect(typeof entitiesStore.getEntities).toBe('function')
    expect(typeof entitiesStore.getById).toBe('function')
    expect(typeof entitiesStore.useById).toBe('function')
    expect(typeof entitiesStore.getByKind).toBe('function')
  })

  it('exposes the stories selectors + open-failure and saved-columns mutators', () => {
    expect(typeof storiesStore.useStories).toBe('function')
    expect(typeof storiesStore.getStories).toBe('function')
    expect(typeof storiesStore.applySaved).toBe('function')
    expect(typeof storiesStore.setOpenFailure).toBe('function')
    expect(typeof storiesStore.clearOpenFailure).toBe('function')
  })

  it('exposes the recovery-report mutators', () => {
    expect(typeof recoveryReportStore.publish).toBe('function')
    expect(typeof recoveryReportStore.claim).toBe('function')
    expect(typeof recoveryReportStore.acknowledge).toBe('function')
  })

  it('exposes the lead picker selector + mutators', () => {
    expect(typeof leadPickerStore.useRequest).toBe('function')
    expect(typeof leadPickerStore.getState).toBe('function')
    expect(typeof leadPickerStore.openLeadPicker).toBe('function')
    expect(typeof leadPickerStore.closeLeadPicker).toBe('function')
  })

  it('resetAllStores clears every store', () => {
    const run: RunState = {
      runId: 'r1',
      kind: 'synthetic',
      gateBehavior: 'no-gate',
      interruptible: null,
      beforeTurn: false,
      actionId: 'a1',
      storyId: null,
      branchId: 'b1',
      abortController: new AbortController(),
      currentPhase: '',
      intermediates: {},
      terminal: Promise.resolve(),
      resolveTerminal: () => {},
    }
    const entity: Entity = {
      id: 'char_1',
      branchId: 'br_1',
      kind: 'character',
      name: 'Test',
      description: null,
      status: 'active',
      retiredReason: null,
      injectionMode: 'auto',
      nameCollisionFlag: 0,
      nameCollisionPartnerId: null,
      nameCollisionReason: null,
      keywords: [],
      priority: 0,
      state: null,
      tags: [],
      embeddingStale: 0,
      isLead: 0,
      createdAt: 1,
      updatedAt: 1,
    }
    generationStore.startRun(run)
    generationStore.startRun({
      ...run,
      runId: 'r_pass',
      kind: PERIODIC_CLASSIFIER_KIND,
      gateBehavior: 'hard-gate',
      interruptible: 'pass',
    })
    generationStore.abortRun('r_pass', 'aborted')
    expect(generationStore.getTxState().deferred.size).toBe(1)
    navigationStore.setCurrentStory('s1')
    entitiesStore.hydrate('br_1', [entity])
    recoveryReportStore.publish({
      reversed: [
        {
          runId: 'r1',
          kind: 'per-turn',
          actionId: 'a1',
          storyId: 's1',
          deltas: 1,
        },
      ],
      failures: [],
      heldStoryIds: [],
    })
    const claimedReport = recoveryReportStore.claim()
    expect(claimedReport).not.toBeNull()
    expect(recoveryReportStore.getSnapshot()).toEqual({
      pendingRecoveryReport: null,
      activeRecoveryReport: claimedReport,
    })

    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    resetAllStores()

    expect(leadPickerStore.getState().request).toBeNull()
    expect(generationStore.getTxState().runs.size).toBe(0)
    expect(generationStore.getTxState().deferred.size).toBe(0)
    expect(navigationStore.getNavigation().currentStoryId).toBeNull()
    expect(entitiesStore.getLoadedBranch()).toBeNull()
    expect(entitiesStore.getEntities('br_1').size).toBe(0)
    expect(recoveryReportStore.getSnapshot()).toEqual({
      pendingRecoveryReport: null,
      activeRecoveryReport: null,
    })
    const settings = appSettingsStore.getAppSettings()
    expect(settings.providers).toEqual([])
    expect(settings.profiles).toEqual([
      { id: DEFAULT_NARRATIVE_PROFILE_ID, kind: 'narrative', name: 'Narrative' },
    ])
    expect(settings.assignments).toEqual({})
    expect(settings.defaultProviderId).toBeNull()
    expect(settings.embeddingModelId).toBeNull()
    expect(settings.embeddingProviderId).toBeNull()
    expect(settings.defaultCalendarId).toBeNull()
    expect(settings.onboardingCompletedAt).toBeNull()
    expect(settings.uiLanguage).toBe('en')
    expect(settings.appearance.density).toBe('default')
    expect(settings.defaultStorySettings).toEqual({ activePackId: BUNDLED_PACK_ID })
    expect(settings.defaultSuggestionCategories).toEqual({
      adventure: DEFAULT_SUGGESTION_CATEGORIES.adventure,
      creative: DEFAULT_SUGGESTION_CATEGORIES.creative,
    })
    expect(settings.diagnostics).toEqual({ enabled: false, debug_level_enabled: false })
  })
})
