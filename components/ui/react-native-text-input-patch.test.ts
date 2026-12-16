import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// patches/react-native.patch backports facebook/react-native#57584 (in RN 0.88): unregistered
// first, a focused TextInput's unmount blur is a no-op, and Android hands its focus and open
// keyboard to another field. Android-only, and CI has no Android lane; see
// lessons-learned/rn-textinput-unmount-keeps-focus.md.
const TEXT_INPUT = 'node_modules/react-native/Libraries/Components/TextInput/TextInput.js'

/** Whether the cleanup of the effect that registers the input blurs before it unregisters. */
function blursBeforeUnregistering(src: string): boolean | undefined {
  const cleanup =
    /TextInputState\.registerInput\(inputRefValue\);\s*return \(\) => \{([\s\S]*?)\n\s*\};/.exec(
      src,
    )?.[1]
  if (cleanup === undefined) return undefined
  const blur = cleanup.indexOf('.blur()')
  const unregister = cleanup.indexOf('TextInputState.unregisterInput(inputRefValue)')
  if (blur < 0 || unregister < 0) return undefined
  return blur < unregister
}

const RN_0_83 = `
    if (inputRefValue != null) {
      TextInputState.registerInput(inputRefValue);

      return () => {
        TextInputState.unregisterInput(inputRefValue);

        if (TextInputState.currentlyFocusedInput() === inputRefValue) {
          nullthrows(inputRefValue).blur();
        }
      };
    }
`

const RN_0_88 = `
    if (inputRefValue != null) {
      TextInputState.registerInput(inputRefValue);

      return () => {
        if (TextInputState.currentlyFocusedInput() === inputRefValue) {
          nullthrows(inputRefValue).blur();
        }

        TextInputState.unregisterInput(inputRefValue);
      };
    }
`

const NO_BLUR = `
      TextInputState.registerInput(inputRefValue);

      return () => {
        TextInputState.unregisterInput(inputRefValue);
      };
`

describe('react-native TextInput unmount blur patch', () => {
  it('reads the cleanup order, and none from a cleanup missing a call', () => {
    expect(blursBeforeUnregistering(RN_0_83)).toBe(false)
    expect(blursBeforeUnregistering(RN_0_88)).toBe(true)
    expect(blursBeforeUnregistering(NO_BLUR)).toBeUndefined()
    expect(blursBeforeUnregistering('return () => {}')).toBeUndefined()
  })

  it('the installed TextInput blurs a still-focused input before it unregisters it', () => {
    expect(
      blursBeforeUnregistering(readFileSync(TEXT_INPUT, 'utf8')),
      `${TEXT_INPUT}: false is RN 0.83's order (the patch is gone), undefined a cleanup without both calls`,
    ).toBe(true)
  })
})
