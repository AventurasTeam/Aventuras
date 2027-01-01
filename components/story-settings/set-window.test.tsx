// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { settingsWindowEditHref } from '@/components/app-settings/settings-links'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import type { UnsavedChangesDialogProps } from '@/components/compounds/unsaved-changes-dialog'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { generationStore, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { StorySettingsSaveSessionProvider, useStorySettingsSection } from './save-session'
import { StorySettingsDialogs } from './save-session-chrome'
import { useSetWindowPush } from './set-window'

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
const dialog = vi.hoisted(() => ({ props: null as unknown }))

vi.mock('expo-router', () => ({ useRouter: () => router }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('@/components/compounds/unsaved-changes-dialog', () => ({
  UnsavedChangesDialog: (props: UnsavedChangesDialogProps) => {
    dialog.props = props
    return null
  },
}))
vi.mock('@/components/compounds/save-bar', () => ({ SaveBar: () => null }))
vi.mock('./definitional-change-dialog', () => ({ DefinitionalChangeDialog: () => null }))

const unsavedChanges = () => dialog.props as UnsavedChangesDialogProps

const REF: ModelRef = { providerId: 'prov_local', modelId: 'org/model:v1' }
const HREF = settingsWindowEditHref(REF.providerId, REF.modelId)

/** A Story Settings screen with one field to edit, and the push its links share. */
function openScreen() {
  const onCommit = vi.fn(async () => {})
  let push: (ref: ModelRef) => void = () => {}
  let edit: () => void = () => {}
  function Section() {
    const [dirty, setDirty] = useState(false)
    push = useSetWindowPush()
    edit = () => setDirty(true)
    useStorySettingsSection({
      id: 'memory-knobs',
      tab: 'memory',
      dirtyFields: dirty ? ['classifier cadence'] : [],
      getPatch: () => ({ classifierCadence: 7 }),
      reset: () => setDirty(false),
    })
    return null
  }
  render(
    <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
      <Section />
      <StorySettingsDialogs />
    </StorySettingsSaveSessionProvider>,
  )
  return {
    onCommit,
    push: () => push,
    press: (ref: ModelRef = REF) => act(() => push(ref)),
    edit: () => act(() => edit()),
  }
}

beforeEach(() => {
  resetAllStores()
  router.push.mockReset()
  dialog.props = null
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useSetWindowPush', () => {
  it("opens the model's window editor at once over a clean session", () => {
    const screen = openScreen()
    screen.press()
    expect(router.push.mock.calls).toEqual([[HREF]])
    expect(unsavedChanges().open).toBe(false)
  })

  // A push to App Settings leaves the story's screens on the stack, so its run goes on.
  it('raises nothing over a run in flight', () => {
    generationStore.startRun({
      runId: 'run_1',
      kind: 'per-turn',
      gateBehavior: 'hard-gate',
      interruptible: null,
      beforeTurn: false,
      actionId: 'act_1',
      storyId: 'story_1',
      branchId: 'br_1',
      abortController: new AbortController(),
      currentPhase: 'narrative',
      intermediates: {},
      terminal: new Promise<void>(() => {}),
      resolveTerminal: () => {},
    })
    openScreen().press()
    expect(router.push.mock.calls).toEqual([[HREF]])
  })

  it('asks first over an unsaved change, and opens it on Discard', () => {
    const screen = openScreen()
    screen.edit()
    screen.press()
    expect(unsavedChanges().open).toBe(true)
    expect(router.push).not.toHaveBeenCalled()

    act(() => unsavedChanges().onDiscard())

    expect(router.push.mock.calls).toEqual([[HREF]])
    expect(screen.onCommit).not.toHaveBeenCalled()
    expect(unsavedChanges().open).toBe(false)
  })

  it('opens it on Save, once the change is written', async () => {
    const screen = openScreen()
    screen.edit()
    screen.press()

    await act(async () => unsavedChanges().onSave())

    expect(screen.onCommit).toHaveBeenCalledExactlyOnceWith({ settings: { classifierCadence: 7 } })
    expect(router.push.mock.calls).toEqual([[HREF]])
  })

  it('opens nothing on Cancel', () => {
    const screen = openScreen()
    screen.edit()
    screen.press()

    act(() => unsavedChanges().onCancel())

    expect(unsavedChanges().open).toBe(false)
    expect(router.push).not.toHaveBeenCalled()
  })

  it('is one function through an edit, so a row it is handed to does not re-render for it', () => {
    const screen = openScreen()
    const first = screen.push()
    screen.edit()
    expect(screen.push()).toBe(first)
  })

  describe('a press that throws', () => {
    function watchFailures() {
      const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
      return (ref: ModelRef, error: string) => {
        expect(logged).toHaveBeenCalledExactlyOnceWith('reader.set_window_failed', {
          ...ref,
          error,
        })
        expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.setWindowFailed'))
      }
    }
    const refusePush = () =>
      router.push.mockImplementation(() => {
        throw new Error('navigation refused')
      })

    it('at once is logged with its model and toasted', () => {
      const expectReported = watchFailures()
      refusePush()
      const screen = openScreen()
      expect(() => screen.press()).not.toThrow()
      expectReported(REF, 'navigation refused')
    })

    it('after the dialog lets it through is too', () => {
      const expectReported = watchFailures()
      refusePush()
      const screen = openScreen()
      screen.edit()
      screen.press()
      expect(() => act(() => unsavedChanges().onDiscard())).not.toThrow()
      expectReported(REF, 'navigation refused')
    })

    // encodeURIComponent throws on a lone UTF-16 surrogate.
    it('over a model id its link cannot encode is too, and opens nothing', () => {
      const expectReported = watchFailures()
      const ref = { providerId: 'prov_local', modelId: '\ud800' }
      const screen = openScreen()
      expect(() => screen.press(ref)).not.toThrow()
      expect(router.push).not.toHaveBeenCalled()
      expectReported(ref, 'URI malformed')
    })
  })
})
