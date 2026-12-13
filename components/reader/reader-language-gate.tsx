import type { ReactElement, ReactNode } from 'react'

import { appliedUiLanguage, applyUiLanguage, resolveStoredUiLanguage } from '@/lib/i18n'

/**
 * Sets this JS context's i18n to the host's UI language before its children render: nothing
 * re-renders on a language change, so a string first rendered in English would stay English.
 */
export function ReaderLanguageGate({
  uiLanguage,
  children,
}: {
  uiLanguage: string
  children: ReactNode
}): ReactElement {
  if (resolveStoredUiLanguage(uiLanguage) !== appliedUiLanguage()) applyUiLanguage(uiLanguage)
  return <>{children}</>
}
