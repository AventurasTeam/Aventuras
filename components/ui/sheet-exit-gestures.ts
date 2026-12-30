import {
  useBottomSheetInternal,
  useGestureEventsHandlersDefault,
  type GestureEventHandlerCallbackType,
  type GestureEventsHandlersHookType,
} from '@gorhom/bottom-sheet'
import { useCallback } from 'react'

/**
 * gorhom's own drag, deaf while a close that its host asked for runs. A drag would stop that exit,
 * and gorhom, dismissing for good by then, would leave the Sheet up with its content dead.
 */
export const useExitProofGestures: GestureEventsHandlersHookType = () => {
  const { handleOnStart, handleOnChange, handleOnEnd, handleOnFinalize } =
    useGestureEventsHandlersDefault()
  const { animatedAnimationState } = useBottomSheetInternal()

  const start = useCallback<GestureEventHandlerCallbackType>(
    (source, payload) => {
      'worklet'
      if (animatedAnimationState.get().isForcedClosing) return
      handleOnStart(source, payload)
    },
    [animatedAnimationState, handleOnStart],
  )
  const change = useCallback<GestureEventHandlerCallbackType>(
    (source, payload) => {
      'worklet'
      if (animatedAnimationState.get().isForcedClosing) return
      handleOnChange(source, payload)
    },
    [animatedAnimationState, handleOnChange],
  )
  const end = useCallback<GestureEventHandlerCallbackType>(
    (source, payload) => {
      'worklet'
      if (animatedAnimationState.get().isForcedClosing) return
      handleOnEnd(source, payload)
    },
    [animatedAnimationState, handleOnEnd],
  )

  return {
    handleOnStart: start,
    handleOnChange: change,
    handleOnEnd: end,
    handleOnFinalize,
  }
}
