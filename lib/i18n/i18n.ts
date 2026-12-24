import { createInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'

import chapters from '@/locales/en/chapters.json'
import common from '@/locales/en/common.json'
import diagnostics from '@/locales/en/diagnostics.json'
import embedder from '@/locales/en/embedder.json'
import history from '@/locales/en/history.json'
import landing from '@/locales/en/landing.json'
import onboarding from '@/locales/en/onboarding.json'
import plot from '@/locales/en/plot.json'
import reader from '@/locales/en/reader.json'
import settings from '@/locales/en/settings.json'
import storySettings from '@/locales/en/story-settings.json'
import wizard from '@/locales/en/wizard.json'
import world from '@/locales/en/world.json'

const resources = {
  en: {
    chapters,
    common,
    diagnostics,
    embedder,
    history,
    landing,
    onboarding,
    plot,
    reader,
    settings,
    storySettings,
    wizard,
    world,
  },
} as const

export const BUNDLED_UI_LANGUAGES: readonly string[] = Object.keys(resources)

// Synchronous init: resources are bundled, no async backend. The instance is
// usable (i18n.t) the moment this module is imported — before any boot logic —
// so the pre-Router recovery screen can resolve copy without the React provider.
export const i18n = createInstance()
void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  ns: [
    'chapters',
    'common',
    'diagnostics',
    'embedder',
    'history',
    'landing',
    'onboarding',
    'plot',
    'reader',
    'settings',
    'storySettings',
    'wizard',
    'world',
  ],
  defaultNS: 'common',
  returnNull: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
})

export const t = i18n.t.bind(i18n)

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: typeof resources.en
  }
}
