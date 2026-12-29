/** Whether two lists hold the same values, ignoring order and repeats. */
export function sameMembers<T>(a: readonly T[], b: readonly T[]): boolean {
  const held = new Set(b)
  return new Set(a).size === held.size && a.every((value) => held.has(value))
}
