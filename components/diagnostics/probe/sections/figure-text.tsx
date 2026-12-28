import type { ReactElement } from 'react'
import { Platform } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text, type TextProps } from '@/components/ui/text'

import type { Line } from './figure'

// On web a plain line takes no name without a role; Android names a text by its label alone.
const NAMING_ROLE = Platform.select({ web: 'img' as const })

/** A line of figures, as wide as its text. */
export function FigureText({ line, ...props }: TextProps & { line: Line }): ReactElement {
  const { text, spoken } = line
  return (
    <Text
      // Android keeps a label its view no longer has, so a filled-in figure takes a new view.
      key={spoken === undefined ? 'drawn' : 'spoken'}
      role={spoken === undefined ? undefined : NAMING_ROLE}
      aria-label={spoken}
      {...props}
    >
      {`${text}${LABEL_SLACK}`}
    </Text>
  )
}
