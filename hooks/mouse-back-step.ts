// Keyed by a token per hold, never by the function: React Compiler can hand two screens one
// shared function (lessons-learned/compiler-hoists-capture-free-handlers.md).
const steps = new Map<object, () => void>()

/** Makes `step` what the mouse's Back runs, until the returned release. */
export function holdMouseBackStep(step: () => void): () => void {
  const holder = {}
  steps.set(holder, step)
  return () => {
    steps.delete(holder)
  }
}

/** The focused screen's step (the latest registered), or null. */
export function mouseBackStep(): (() => void) | null {
  return [...steps.values()].at(-1) ?? null
}
