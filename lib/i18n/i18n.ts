import { createInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'

import chapters from '@/locales/en/chapters.json'
import common from '@/locales/en/common.json'
import embedder from '@/locales/en/embedder.json'
import history from '@/locales/en/history.json'
import landing from '@/locales/en/landing.json'
import plot from '@/locales/en/plot.json'
import reader from '@/locales/en/reader.json'
import settings from '@/locales/en/settings.json'
import storySettings from '@/locales/en/story-settings.json'
import wizard from '@/locales/en/wizard.json'
import world from '@/locales/en/world.json'
import chaptersNl from '@/locales/nl/chapters.json'
import commonNl from '@/locales/nl/common.json'
import embedderNl from '@/locales/nl/embedder.json'
import historyNl from '@/locales/nl/history.json'
import landingNl from '@/locales/nl/landing.json'
import plotNl from '@/locales/nl/plot.json'
import readerNl from '@/locales/nl/reader.json'
import settingsNl from '@/locales/nl/settings.json'
import storySettingsNl from '@/locales/nl/story-settings.json'
import wizardNl from '@/locales/nl/wizard.json'
import worldNl from '@/locales/nl/world.json'

const resources = {
  en: {
    chapters,
    common,
    embedder,
    history,
    landing,
    plot,
    reader,
    settings,
    storySettings,
    wizard,
    world,
  },
  nl: {
    chapters: chaptersNl,
    common: commonNl,
    embedder: embedderNl,
    history: historyNl,
    landing: landingNl,
    plot: plotNl,
    reader: readerNl,
    settings: settingsNl,
    storySettings: storySettingsNl,
    wizard: wizardNl,
    world: worldNl,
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
    'embedder',
    'history',
    'landing',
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
