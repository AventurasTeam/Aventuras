import type { ComponentProps, Ref } from 'react'
import type { TextInput } from 'react-native'

type TextInputProps = ComponentProps<typeof TextInput>

export type ControlledTextSyncArgs = {
  value: TextInputProps['value']
  defaultValue: TextInputProps['defaultValue']
  onChange: TextInputProps['onChange']
  onSubmitEditing: TextInputProps['onSubmitEditing']
  /** Left out by a multiline field, whose Enter is a line break. */
  onKeyPress?: TextInputProps['onKeyPress']
}

export type ControlledTextSyncResult = {
  hostRef: Ref<TextInput> | undefined
  /** Spread last: it holds `onKeyPress` only where it wraps the one it was given. */
  fieldProps: Pick<
    TextInputProps,
    'value' | 'defaultValue' | 'onChange' | 'onSubmitEditing' | 'onKeyPress'
  >
}
