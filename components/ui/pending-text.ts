// On Android a touch on a button leaves a field focused, so no blur commits its text first.
const held = new Map<string, () => void>()
let touchedIn: string | null = null

/** Runs `commit` on every touch outside the field `id`, until released. */
export function holdPendingText(id: string, commit: () => void): () => void {
  held.set(id, commit)
  return () => held.delete(id)
}

/** Spread on the field's wrapper. A spread, as React Native's types lack the capture handler. */
export function pendingTextProps(id: string) {
  return {
    onTouchStartCapture: () => {
      touchedIn = id
    },
  }
}

/** For the app's root, on `onTouchStart`: after every mark, and before the lift's `onPress`. */
export function commitPendingText(): void {
  for (const [id, commit] of held) if (id !== touchedIn) commit()
  touchedIn = null
}
