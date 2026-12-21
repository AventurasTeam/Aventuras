import { describe, it, expect, vi } from 'vitest'
import { ActivityRecorder } from '#lib/services/activity/index.ts'
import { StyleReviewScheduler, type StyleReviewCheckInput } from './StyleReviewScheduler'

const input = (over: Partial<StyleReviewCheckInput> = {}): StyleReviewCheckInput => ({
  storyId: 'story',
  entries: ['n1', 'n2', 'n3'].map((id) => ({
    id,
    type: 'narration',
  })) as StyleReviewCheckInput['entries'],
  mode: 'adventure',
  pov: 'second',
  tense: 'present',
  enabled: true,
  triggerInterval: 3,
  recentEntriesCount: 10,
  reviews: [],
  newTurn: true,
  source: 'test',
  ...over,
})

const review = (over = {}) => ({
  phrases: [],
  overallAssessment: 'Fine.',
  reviewedEntryCount: 3,
  timestamp: 0,
  ...over,
})

function recorded() {
  const recorder = new ActivityRecorder()
  recorder.setReporting('tree')
  recorder.startTurn('entry')
  const parentId = recorder.startStep('After the turn')
  return {
    reporting: { activity: recorder, parentId },
    parentId,
    steps: () => recorder.activeTurn!.steps.slice(1),
  }
}

describe('the recorded style review', () => {
  it('records a due review as an LLM step under the parent, passing it as the request parent', async () => {
    const { reporting, parentId, steps } = recorded()
    const analyzeStyle = vi.fn(async (..._args: unknown[]) => review())

    await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(input(), undefined, reporting)

    const [step] = steps()
    expect(step).toMatchObject({ label: 'Style review', parentId, isLLM: true, status: 'done' })
    expect(analyzeStyle.mock.calls[0][5]).toBe(step.id)
  })

  it('records nothing when the review is not due', async () => {
    const { reporting, steps } = recorded()
    const analyzeStyle = vi.fn(async () => review())

    await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(
      input({ triggerInterval: 4 }),
      undefined,
      reporting,
    )

    expect(analyzeStyle).not.toHaveBeenCalled()
    expect(steps()).toEqual([])
  })

  it('fails the step with the reason the review absorbed, and still sets the result', async () => {
    const { reporting, steps } = recorded()
    const setResult = vi.fn(async () => {})
    const analyzeStyle = vi.fn(async () => review({ failure: '401 · invalid API key' }))

    await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(
      input(),
      { setLoading: vi.fn(), setResult },
      reporting,
    )

    expect(steps()[0]).toMatchObject({ status: 'failed', error: '401 · invalid API key' })
    expect(setResult).toHaveBeenCalledWith(
      expect.objectContaining({ failure: '401 · invalid API key' }),
      'story',
      'n3',
    )
  })

  it('never reviews on a regenerate, even when one is due', async () => {
    const analyzeStyle = vi.fn(async () => review())

    const result = await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(
      input({ newTurn: false }),
    )

    expect(result).toEqual({ triggered: false })
    expect(analyzeStyle).not.toHaveBeenCalled()
  })

  it('fails the step on a throw and stays non-fatal', async () => {
    const { reporting, steps } = recorded()
    const analyzeStyle = vi.fn(async () => {
      throw new Error('provider down')
    })

    const setResult = vi.fn(async () => {})
    const result = await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(
      input(),
      { setLoading: vi.fn(), setResult },
      reporting,
    )

    expect(result).toEqual({ triggered: false, failed: true })
    expect(setResult).toHaveBeenCalledWith(
      expect.objectContaining({ failure: 'provider down' }),
      'story',
      'n3',
    )
    expect(steps()[0]).toMatchObject({ status: 'failed', error: 'provider down' })
  })

  it('does not start a second review while one is running for the story', async () => {
    let finish!: () => void
    const analyzeStyle = vi.fn(
      () => new Promise<ReturnType<typeof review>>((resolve) => (finish = () => resolve(review()))),
    )
    const scheduler = new StyleReviewScheduler({ analyzeStyle })

    const first = scheduler.checkAndTrigger(input())
    const second = await new StyleReviewScheduler({ analyzeStyle }).checkAndTrigger(input())

    expect(second).toEqual({ triggered: false })
    expect(analyzeStyle).toHaveBeenCalledTimes(1)
    finish()
    await first
    const later = await new StyleReviewScheduler({
      analyzeStyle: async () => review(),
    }).checkAndTrigger(input())
    expect(later.triggered).toBe(true)
  })
})

describe('a story whose prompts do not word the review', () => {
  const reason =
    "The Adventure Mode template in this story's prompt pack has no style guidance block."

  it('fails the step with the reason on every new turn, without a request or a stored review', async () => {
    const { reporting, steps } = recorded()
    const analyzeStyle = vi.fn(async () => review())
    const setResult = vi.fn(async () => {})
    const scheduler = new StyleReviewScheduler({ analyzeStyle, unusedReason: async () => reason })
    const callbacks = { setLoading: vi.fn(), setResult }

    // Due on the first turn, not on the second: both fail.
    const first = await scheduler.checkAndTrigger(input(), callbacks, reporting)
    await scheduler.checkAndTrigger(input({ triggerInterval: 4 }), callbacks, reporting)

    expect(first).toEqual({ triggered: false, failed: true })
    expect(steps()).toMatchObject([
      { label: 'Style review', status: 'failed', error: reason },
      { label: 'Style review', status: 'failed', error: reason },
    ])
    expect(analyzeStyle).not.toHaveBeenCalled()
    expect(setResult).not.toHaveBeenCalled()
  })

  it('adds no step on a regenerate', async () => {
    const { reporting, steps } = recorded()
    const unusedReason = vi.fn(async () => reason)

    await new StyleReviewScheduler({
      analyzeStyle: vi.fn(async () => review()),
      unusedReason,
    }).checkAndTrigger(input({ newTurn: false }), undefined, reporting)

    expect(steps()).toEqual([])
    expect(unusedReason).not.toHaveBeenCalled()
  })

  it('reviews as usual when the prompts word it or the check throws', async () => {
    for (const unusedReason of [
      async () => undefined,
      async () => {
        throw new Error('pack read failed')
      },
    ]) {
      const analyzeStyle = vi.fn(async () => review())
      const result = await new StyleReviewScheduler({ analyzeStyle, unusedReason }).checkAndTrigger(
        input(),
      )
      expect(result.triggered).toBe(true)
      expect(analyzeStyle).toHaveBeenCalledOnce()
    }
  })
})
