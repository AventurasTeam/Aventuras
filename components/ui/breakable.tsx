import { Fragment, type ReactNode } from 'react'
import { Platform } from 'react-native'

/** A place a line may break inside a word. `<wbr>` on web, as it stays out of the text. */
export const WORD_BREAK: ReactNode = Platform.OS === 'web' ? <wbr /> : '\u200B'

/**
 * Lets a kind, a host or a path break after a separator, where it would else break inside a word
 * or take a line of its own. For a `Text`'s children.
 */
export function breakable(text: string): ReactNode {
  return text.split(/(?<=[._/])/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? WORD_BREAK : null}
      {part}
    </Fragment>
  ))
}
