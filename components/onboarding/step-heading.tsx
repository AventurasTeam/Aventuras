import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'

export type StepHeadingProps = {
  title: string
  intro?: string
}

/** A wizard step's heading: its title over a rule, and the intro under it when the step has one. */
export function StepHeading({ title, intro }: StepHeadingProps): ReactElement {
  return (
    <View className="gap-2">
      <Heading level={2} size="base">
        {title}
      </Heading>
      <View className="h-px bg-border" />
      {intro === undefined ? null : (
        <Text size="sm" variant="muted">
          {intro}
        </Text>
      )}
    </View>
  )
}
