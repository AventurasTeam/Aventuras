import type { ComponentProps, Ref } from 'react'
import type { TextInput } from 'react-native'

type TextInputProps = ComponentProps<typeof TextInput>

export type ControlledTextSyncArgs = {
  value: TextInputProps['value']
  defaultValue: TextInputProps['defaultValue']
  onChange: TextInputProps['onChange']
  onSubmitEditing: TextInputProps['onSubmitEditing']
}

export type ControlledTextSyncResult = {
  hostRef: Ref<TextInput> | undefined
  fieldProps: Pick<TextInputProps, 'value' | 'defaultValue' | 'onChange' | 'onSubmitEditing'>
}
