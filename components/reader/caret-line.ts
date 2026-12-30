const TEXT_STYLES = [
  'direction',
  'fontFamily',
  'fontFeatureSettings',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'overflowWrap',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'tabSize',
  'textAlign',
  'textIndent',
  'whiteSpace',
  'wordBreak',
  'wordSpacing',
] as const

/**
 * The top of the line a textarea's caret stands on, in viewport coordinates, with the box's padding
 * over it and held to the box. The DOM gives no geometry for a textarea's text, so a copy is laid
 * out.
 */
export function caretLineTop(textarea: HTMLTextAreaElement): number {
  const doc = textarea.ownerDocument
  const style = getComputedStyle(textarea)
  const copy = doc.createElement('div')
  for (const name of TEXT_STYLES) copy.style[name] = style[name]
  copy.style.boxSizing = 'border-box'
  copy.style.width = `${textarea.clientWidth}px`
  copy.style.position = 'fixed'
  copy.style.top = '0'
  copy.style.left = '0'
  copy.style.visibility = 'hidden'

  const { value, selectionEnd: caret } = textarea
  // The rest of the word goes along: it decides which line the word is on.
  const mark = doc.createElement('span')
  mark.textContent = /^\S+/.exec(value.slice(caret))?.[0] ?? '\u200b'
  copy.append(value.slice(0, caret), mark)
  doc.body.append(copy)
  const lineOffset = mark.getClientRects()[0].top - copy.getBoundingClientRect().top
  copy.remove()

  const box = textarea.getBoundingClientRect()
  const textTop = box.top + textarea.clientTop - textarea.scrollTop
  const lineTop = textTop + lineOffset - parseFloat(style.paddingTop)
  return Math.min(Math.max(lineTop, box.top), box.bottom)
}
