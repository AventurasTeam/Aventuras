import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { FadeIn } from 'react-native-reanimated'

import { NativeOnlyAnimatedView } from '@/components/ui/native-only-animated-view'
import { cn } from '@/lib/utils'

// Native's; `animate-fade-in` takes as long on web.
const FADE_MS = 200

/** Web's fade, its class dropped once it has run: showing a covered hub again would restart it. */
function WebFadeIn({ active, children }: { active: boolean; children: ReactNode }): ReactElement {
  const ref = useRef<View>(null)
  const [ended, setEnded] = useState(false)
  const fading = Platform.OS === 'web' && active && !ended
  useEffect(() => {
    if (!fading) return undefined
    // RN-Web's View passes no animation events on, but its ref is the DOM node.
    const node = ref.current as unknown as HTMLElement
    const end = () => setEnded(true)
    node.addEventListener('animationend', end)
    return () => node.removeEventListener('animationend', end)
  }, [fading])
  return (
    <View ref={ref} className={cn(fading && 'animate-fade-in')}>
      {children}
    </View>
  )
}

/** Fades `children` in when `value` changes while mounted; a row scrolled into view doesn't flash. */
export function FadeOnChange({
  value,
  children,
}: {
  value: string
  children: ReactNode
}): ReactElement {
  const [valueAtMount] = useState(value)
  const fade = value !== valueAtMount
  return (
    <NativeOnlyAnimatedView key={value} entering={fade ? FadeIn.duration(FADE_MS) : undefined}>
      <WebFadeIn active={fade}>{children}</WebFadeIn>
    </NativeOnlyAnimatedView>
  )
}
