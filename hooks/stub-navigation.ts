/** Just the slice `useIsRouteFocused` reads, with blur and focus driven by hand. */
export function stubNavigation(initiallyFocused: boolean) {
  const listeners = new Map<string, Set<() => void>>()
  let focused = initiallyFocused
  return {
    value: {
      isFocused: () => focused,
      addListener: (event: string, listener: () => void) => {
        const set = listeners.get(event) ?? new Set<() => void>()
        set.add(listener)
        listeners.set(event, set)
        return () => set.delete(listener)
      },
    },
    /** Before a story mounts: sets the focus and tells no listener. */
    reset(next: boolean) {
      focused = next
    },
    emit(event: 'focus' | 'blur') {
      focused = event === 'focus'
      listeners.get(event)?.forEach((listener) => listener())
    },
    listenerCount: () => (listeners.get('focus')?.size ?? 0) + (listeners.get('blur')?.size ?? 0),
  }
}
