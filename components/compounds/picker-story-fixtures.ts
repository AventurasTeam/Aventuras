import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import type { DbBridge, DbProxyQuery } from '@/types/db-bridge'

// Storybook has no bridge, so a write whose rejection is caught would pass unseen; this one
// records each call and resolves as the real one would.
function recordingBridge() {
  return {
    query: fn(async () => ({ rows: [] })),
    exec: fn(async () => {}),
    transaction: fn(async () => ({ ok: true as const })),
    batch: fn(async (queries: DbProxyQuery[]) => queries.map(() => ({ rows: [] }))),
  } satisfies DbBridge
}

/**
 * A settings picker's story: picking `option` reaches `onChange` with `value` and nothing else, no
 * database call and no change to `stored()`, the store slice the picker sits over.
 */
export function pickReachesOnChangeOnly(pick: {
  trigger: () => HTMLElement
  option: string
  value: string
  stored: () => unknown
}) {
  let bridge = recordingBridge()
  return {
    beforeEach: () => {
      const previous = window.aventurasDb
      bridge = recordingBridge()
      window.aventurasDb = bridge
      return () => {
        if (previous) window.aventurasDb = previous
        else delete window.aventurasDb
      }
    },
    play: async ({ args }: { args: { onChange: unknown } }) => {
      const before = pick.stored()
      await userEvent.click(pick.trigger())
      await userEvent.click(await screen.findByRole('option', { name: pick.option }))
      await waitFor(() => expect(args.onChange).toHaveBeenCalledWith(pick.value))
      expect(args.onChange).toHaveBeenCalledTimes(1)
      expect(pick.stored()).toBe(before)
      expect(bridge.transaction).not.toHaveBeenCalled()
      expect(bridge.batch).not.toHaveBeenCalled()
      expect(bridge.query).not.toHaveBeenCalled()
      expect(bridge.exec).not.toHaveBeenCalled()
    },
  }
}
