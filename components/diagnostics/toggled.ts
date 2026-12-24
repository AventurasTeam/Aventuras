/** `list` without `value` where it holds it, else with `value` added: a filter chip's press. */
export function toggled<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}
