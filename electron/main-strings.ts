import { en } from './strings/en'

/** macOS app menu; `{app}` becomes the app name. */
type AppNameLabel = `${string}{app}${string}`

export type MainMenuStrings = Readonly<{
  file: string
  edit: string
  view: string
  window: string
  /** Linux and Windows File menu. */
  close: string
  /** macOS File menu (Electron's darwin default). */
  closeWindow: string
  /** Linux. */
  quit: string
  /** Windows (Electron's win32 default). */
  exit: string
  quitApp: AppNameLabel
  aboutApp: AppNameLabel
  hideApp: AppNameLabel
  undo: string
  redo: string
  cut: string
  copy: string
  paste: string
  pasteAndMatchStyle: string
  delete: string
  selectAll: string
  substitutions: string
  showSubstitutions: string
  smartQuotes: string
  smartDashes: string
  textReplacement: string
  speech: string
  startSpeaking: string
  stopSpeaking: string
  resetZoom: string
  zoomIn: string
  zoomOut: string
  toggleFullscreen: string
  services: string
  hideOthers: string
  unhide: string
  minimize: string
  zoom: string
  front: string
}>

/** The labels `electron-context-menu` shows under main's options (assignable to its `Labels`). */
export type MainContextMenuStrings = Readonly<{
  cut: string
  copy: string
  paste: string
  selectAll: string
  copyLink: string
  copyImage: string
  /** `{selection}` is the library's placeholder for the selected text. */
  lookUpSelection: `${string}{selection}${string}`
  learnSpelling: string
  inspect: string
}>

export type MainStrings = Readonly<{
  menu: MainMenuStrings
  contextMenu: MainContextMenuStrings
  bootFailureTitle: string
}>

export const MAIN_FALLBACK_LANGUAGE = 'en'

/** One table per bundled UI language: main's tsconfig can't reach `locales/`. */
export const MAIN_STRING_TABLES: Readonly<Record<string, MainStrings>> = { en }

/**
 * The renderer's rule (lib/i18n), repeated because main can't import it. A stored code keeps its
 * table or is English, never the OS language; with none stored, the first OS tag whose primary
 * subtag has a table wins, else English.
 */
export function resolveMainLanguage(
  stored: string | null,
  osTags: readonly string[],
  tables: Readonly<Record<string, MainStrings>> = MAIN_STRING_TABLES,
): string {
  if (stored !== null) return Object.hasOwn(tables, stored) ? stored : MAIN_FALLBACK_LANGUAGE
  for (const tag of osTags) {
    // Linux lists POSIX names, which can carry a codeset or modifier: de.UTF-8, de@euro.
    const language = tag.split(/[-_.@]/)[0].toLowerCase()
    if (Object.hasOwn(tables, language)) return language
  }
  return MAIN_FALLBACK_LANGUAGE
}

export function mainStringsFor(
  language: string,
  tables: Readonly<Record<string, MainStrings>> = MAIN_STRING_TABLES,
): MainStrings {
  return Object.hasOwn(tables, language) ? tables[language] : (tables[MAIN_FALLBACK_LANGUAGE] ?? en)
}
