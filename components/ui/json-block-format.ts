function stringOf(data: unknown): string {
  try {
    return String(data)
  } catch {
    return '[object Object]'
  }
}

// A raw newline never occurs inside a JSON string, so `[` before one always opens an array.
const NUMBER_ARRAY = /\[\n\s*(-?\d[-+.\deE,\s]*)\]/g

/** An embedding a number to a line is a text hundreds of thousands of px tall. */
function numbersOnOneLine(json: string): string {
  return json.replace(
    NUMBER_ARRAY,
    (_, items: string) => `[${items.trimEnd().replace(/,\s+/g, ', ')}]`,
  )
}

/**
 * An array of numbers takes one line, and all of it does with `indent` 0. Never throws, as it runs
 * in render: a body nested thousands deep overflows `String` too.
 */
export function formatJSON(data: unknown, indent = 2): string {
  try {
    return numbersOnOneLine(JSON.stringify(data, null, indent) ?? '')
  } catch {
    return stringOf(data)
  }
}
