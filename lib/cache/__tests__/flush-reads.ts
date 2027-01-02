import { act } from '@testing-library/react'

/**
 * Past every read already asked for, by timer order and never by elapsed time: a read settles in
 * microtasks, then TanStack notifies on a zero timer. Two hops are past both, so a check that
 * nothing changed can fail; the third is slack. `after` is a wait of the code's own, such as a
 * debounce, to let run out first.
 */
export async function flushReads(after = 0): Promise<void> {
  await act(async () => {
    if (after > 0) await new Promise((resolve) => setTimeout(resolve, after))
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
