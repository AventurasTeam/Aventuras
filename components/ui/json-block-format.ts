function stringOf(data: unknown): string {
  try {
    return String(data)
  } catch {
    return '[object Object]'
  }
}

/** Never throws, as it runs in render: a body nested thousands deep overflows `String` too. */
export function formatJSON(data: unknown): string {
  try {
    return JSON.stringify(data, null, 2) ?? ''
  } catch {
    return stringOf(data)
  }
}
