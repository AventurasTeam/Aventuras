// Play helper: stories import it; app code never does.

export type MutationOrderEvent = 'removed' | 'added'

/**
 * Records, in the order the DOM changed under `root`, when `removed` first leaves it and when an
 * element matching `isAdded` first enters it. Read from the mutation records, not the DOM: one
 * batch can carry both changes, and the DOM then shows only their end state.
 */
export function recordMutationOrder(
  root: Node,
  watch: { removed: Node; isAdded: (element: Element) => boolean },
): { events: readonly MutationOrderEvent[]; stop: () => void } {
  const events: MutationOrderEvent[] = []
  const note = (event: MutationOrderEvent) => {
    if (!events.includes(event)) events.push(event)
  }
  const holdsRemoved = (node: Node) => node === watch.removed || node.contains(watch.removed)
  const holdsAdded = (node: Node) =>
    node instanceof Element &&
    (watch.isAdded(node) || Array.from(node.querySelectorAll('*')).some(watch.isAdded))
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.removedNodes)) if (holdsRemoved(node)) note('removed')
      for (const node of Array.from(record.addedNodes)) if (holdsAdded(node)) note('added')
    }
  })
  observer.observe(root, { childList: true, subtree: true })
  return { events, stop: () => observer.disconnect() }
}
