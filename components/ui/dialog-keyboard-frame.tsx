import type { ReactNode } from 'react'

// Web and Electron have no soft keyboard to make room for; the native variant carries it.
export function DialogKeyboardFrame({ children }: { children: ReactNode }) {
  return <>{children}</>
}
