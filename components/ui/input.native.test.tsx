// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { View } from 'react-native'
import { afterEach, describe, expect, it } from 'vitest'

import { Input, InputComponentContext, type InputComponent } from './input'

const drawn: string[] = []
// react-native-web drops a TextInput's className, so a stand-in records it.
const Recorder: InputComponent = ({ className }) => {
  drawn.push(...(className ?? '').split(' '))
  return null
}

afterEach(() => {
  cleanup()
  drawn.length = 0
})

// Android gives a TextInput without vertical padding its theme's, which takes about half of a
// field's height and cuts large text.
describe("a field's own vertical padding", () => {
  it.each([
    ['plain', undefined],
    ['adorned', <View key="icon" />],
  ])('is none on the %s field', (_, leading) => {
    render(
      <InputComponentContext.Provider value={Recorder}>
        <Input leading={leading} />
      </InputComponentContext.Provider>,
    )

    expect(drawn).toContain('py-0')
  })
})
