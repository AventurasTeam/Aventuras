import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { toast } from '@/lib/toast'

import { saveRejectionError } from './save-rejection'
import { StorySettingsInvalidSaveError } from './save-session'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

const MODE_LOCKED =
  "Not saved: this story has had its first turn, so its mode can't change any more."
const LEAD_REQUIRED = 'This mode or narration needs a lead on this branch. Set one first.'

let toasted: MockInstance<typeof toast.error>

beforeEach(() => {
  toasted = vi.spyOn(toast, 'error').mockReturnValue('')
})

afterEach(() => {
  vi.restoreAllMocks()
})

function rejectionOf(reason: Parameters<typeof saveRejectionError>[0]) {
  const client = createQueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const error = saveRejectionError(reason, client)
  return { error, invalidated: invalidate.mock.calls.map(([filters]) => filters?.queryKey) }
}

describe('saveRejectionError', () => {
  it("toasts a missing lead, reads every branch's lead again and holds the drafts", () => {
    const { error, invalidated } = rejectionOf('needs lead')
    expect(toasted.mock.calls).toEqual([[LEAD_REQUIRED]])
    expect(invalidated).toEqual([['branch-lead']])
    expect(error).toBeInstanceOf(StorySettingsInvalidSaveError)
    expect(error.message).toBe(LEAD_REQUIRED)
  })

  it('toasts a locked mode, reads the turns again and holds the drafts', () => {
    const { error, invalidated } = rejectionOf('mode locked')
    expect(toasted.mock.calls).toEqual([[MODE_LOCKED]])
    expect(invalidated).toEqual([['story-has-turns']])
    expect(error).toBeInstanceOf(StorySettingsInvalidSaveError)
    expect(error.message).toBe(MODE_LOCKED)
  })

  it.each(['generation in flight', 'draft story', 'definition unreadable'] as const)(
    'leaves %s to the generic failed toast',
    (reason) => {
      const { error, invalidated } = rejectionOf(reason)
      expect(error).not.toBeInstanceOf(StorySettingsInvalidSaveError)
      expect(error.message).toBe(reason)
      expect(toasted).not.toHaveBeenCalled()
      expect(invalidated).toEqual([])
    },
  )
})
