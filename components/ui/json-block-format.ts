function stringOf(data: unknown): string {
  try {
    return String(data)
  } catch {
    return '[object Object]'
  }
}

/**
 * On one line with `indent` 0. Never throws, as it runs in render: a body nested thousands deep
 * overflows `String` too.
 */
export function formatJSON(data: unknown, indent = 2): string {
  try {
    return JSON.stringify(data, null, indent) ?? ''
  } catch {
    return stringOf(data)
  }
}
