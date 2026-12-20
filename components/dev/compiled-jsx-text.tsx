import { View } from 'react-native'

import { Text } from '@/components/ui/text'

/**
 * JSX text split from an expression across lines, compiled like any app source: Storybook's pin
 * that the compiler's output keeps the space beside the expression. Prettier would join the lines.
 */
export function CompiledJsxText({ value }: { value: string }) {
  return (
    <View>
      {/* prettier-ignore */}
      <Text testID="compiled-jsx-text-lead">
        ⚠ {value}
      </Text>
      {/* prettier-ignore */}
      <Text testID="compiled-jsx-text-around">
        Hello {value} world
      </Text>
    </View>
  )
}
