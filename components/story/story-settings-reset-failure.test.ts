import { afterEach, describe, expect, it, vi } from 'vitest'

import { StorySettingsStaleStoreError } from '@/lib/actions'
import { logger } from '@/lib/diagnostics'
import { toast } from '@/lib/toast'

import { reportStorySettingsResetFailure } from './story-settings-reset-failure'

afterEach(() => {
  vi.restoreAllMocks()
})

function spies() {
  return {
    warning: vi.spyOn(toast, 'warning').mockReturnValue(''),
    error: vi.spyOn(toast, 'error').mockReturnValue(''),
    logError: vi.spyOn(logger, 'error').mockImplementation(() => {}),
    logWarn: vi.spyOn(logger, 'warn').mockImplementation(() => {}),
  }
}

describe('reportStorySettingsResetFailure', () => {
  it('warns of a reset that landed with a stale store, never as an error', async () => {
    const { warning, error, logError, logWarn } = spies()

    reportStorySettingsResetFailure(new StorySettingsStaleStoreError(), 's1')
    await Promise.resolve()

    expect(warning).toHaveBeenCalledWith(
      "Settings were reset, but the story list couldn't refresh. Reopen the story to continue.",
    )
    expect(logWarn).toHaveBeenCalledWith('action_layer.story_settings_reset_stale', {
      storyId: 's1',
    })
    expect(error).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
  })

  it('reads any other failure as a failed reset', async () => {
    const { warning, error, logError } = spies()

    reportStorySettingsResetFailure(new Error('SQLITE_BUSY'), 's1')

    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith("Couldn't reset this story's settings. Please try again."),
    )
    expect(logError).toHaveBeenCalledWith('action_layer.story_settings_reset_failed', {
      storyId: 's1',
      error: 'SQLITE_BUSY',
    })
    expect(warning).not.toHaveBeenCalled()
  })
})
