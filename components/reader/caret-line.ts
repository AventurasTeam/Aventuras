const COPIED_ATTRIBUTES = new Set(['class', 'dir', 'style'])
// Longer than any word whose end could still move it to the next line.
const WORD_REST_MAX = 80

/**
 * The rest of the word `text` starts in, with the signs that keep to it. By the language's own words
 * and not up to the next space: Chinese, Japanese or Thai would run to the paragraph's end.
 */
function wordRest(text: string): string {
  let rest = ''
  let hasWord = false
  const words = new Intl.Segmenter(undefined, { granularity: 'word' })
  for (const { segment, isWordLike } of words.segment(text.slice(0, WORD_REST_MAX))) {
    if (/^\s/.test(segment) || (hasWord && isWordLike === true)) break
    rest += segment
    hasWord ||= isWordLike === true
  }
  return rest
}

/**
 * The top of the line a textarea's caret stands on, in viewport coordinates, with the box's padding
 * over it and held to the box. The DOM gives no geometry for a textarea's text, so a copy of the
 * box measures it. The copy takes its size of text from the box's classes: Android's WebView applies
 * the system's font scale once more to a computed size set on another element.
 */
export function caretLineTop(textarea: HTMLTextAreaElement): number {
  const copy = textarea.cloneNode() as HTMLTextAreaElement
  for (const name of copy.getAttributeNames()) {
    if (!COPIED_ATTRIBUTES.has(name)) copy.removeAttribute(name)
  }
  // Its own scrollbar would take width the box's text may have. The borders are not `clientLeft`,
  // which counts a scrollbar on the left in.
  const { borderLeftWidth, borderRightWidth } = getComputedStyle(textarea)
  const borders = parseFloat(borderLeftWidth) + parseFloat(borderRightWidth)
  copy.style.overflow = 'hidden'
  copy.style.width = `${textarea.clientWidth + borders}px`
  copy.style.height = '0'
  copy.style.minHeight = '0'
  copy.style.maxHeight = 'none'
  copy.style.position = 'fixed'
  copy.style.visibility = 'hidden'
  textarea.after(copy)

  const { value, selectionStart, selectionEnd, selectionDirection } = textarea
  const caret = selectionDirection === 'backward' ? selectionStart : selectionEnd
  copy.value = ''
  const oneLine = copy.scrollHeight
  // The rest of the word goes along: it decides which line the word is on.
  copy.value = value.slice(0, caret) + wordRest(value.slice(caret))
  const linesAbove = copy.scrollHeight - oneLine
  copy.remove()

  const box = textarea.getBoundingClientRect()
  const lineTop = box.top + textarea.clientTop - textarea.scrollTop + linesAbove
  return Math.min(Math.max(lineTop, box.top), box.bottom)
}
