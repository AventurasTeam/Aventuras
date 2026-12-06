const fold = (name: string): string => name.trim().toLowerCase()

/**
 * `baseName`, else the first of `baseName (2)`, `baseName (3)`, … that no provider uses. Names
 * compare trimmed and ignoring case.
 */
export function defaultProviderDisplayName(
  baseName: string,
  namesInUse: readonly string[],
): string {
  const taken = new Set(namesInUse.map(fold))
  if (!taken.has(fold(baseName))) return baseName
  let suffix = 2
  while (taken.has(fold(`${baseName} (${suffix})`))) suffix += 1
  return `${baseName} (${suffix})`
}
