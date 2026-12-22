import { BUNDLED_UI_LANGUAGES, i18n } from './i18n'

/** A code a bundle has: only this module's resolvers, guard and getters produce one. */
export type UiLanguage = string & { readonly __brand: 'UiLanguage' }

const SHIPPED = BUNDLED_UI_LANGUAGES as readonly UiLanguage[]

export const FALLBACK_UI_LANGUAGE = 'en' as UiLanguage

type TestRegistration = { code: string; namespace: string; shipped: unknown }

let currentBundled: readonly UiLanguage[] = SHIPPED
let applied: UiLanguage = FALLBACK_UI_LANGUAGE
const testRegistrations: TestRegistration[] = []

function primarySubtag(tag: string): string {
  return tag.split(/[-_]/)[0].toLowerCase()
}

/** The first tag whose primary subtag a bundle has, case-insensitive; English when none does. */
export function resolveOsUiLanguage(
  tags: readonly string[],
  bundled: readonly UiLanguage[] = currentBundled,
): UiLanguage {
  for (const tag of tags) {
    const primary = primarySubtag(tag)
    const match = bundled.find((code) => code.toLowerCase() === primary)
    if (match !== undefined) return match
  }
  return FALLBACK_UI_LANGUAGE
}

/** A bundled code stays itself; anything else (removed locale, hand-edited row) is English. */
export function resolveStoredUiLanguage(
  code: string,
  bundled: readonly UiLanguage[] = currentBundled,
): UiLanguage {
  return bundled.find((known) => known === code) ?? FALLBACK_UI_LANGUAGE
}

/** The bundled list with test registrations; BUNDLED_UI_LANGUAGES is the shipped set. */
export function bundledUiLanguages(): readonly UiLanguage[] {
  return currentBundled
}

export function isBundledUiLanguage(code: string): code is UiLanguage {
  return currentBundled.some((known) => known === code)
}

/**
 * Sets i18next, and the document's lang where one exists, to the code's resolution and records it
 * as applied. Rebuilds nothing.
 */
export function applyUiLanguage(code: string): void {
  const next = resolveStoredUiLanguage(code)
  // Bundled resources and no backend: i18next has switched by the time changeLanguage returns.
  void i18n.changeLanguage(next)
  applied = next
  if (typeof document !== 'undefined') document.documentElement.lang = next
}

/** The language the app runs in. */
export function appliedUiLanguage(): UiLanguage {
  return applied
}

/** Tests only: registers a language's resources and counts it as bundled. */
export function __addTestUiLanguage(
  code: string,
  namespaces: Readonly<Record<string, Record<string, unknown>>>,
): void {
  for (const [namespace, resources] of Object.entries(namespaces)) {
    const seen = testRegistrations.some((r) => r.code === code && r.namespace === namespace)
    if (!seen) {
      const shipped: unknown = i18n.getResourceBundle(code, namespace)
      testRegistrations.push({ code, namespace, shipped })
      // A private copy first, so the deep merge below never writes into a shipped locale's objects.
      if (shipped !== undefined) i18n.addResourceBundle(code, namespace, shipped, false, true)
    }
    i18n.addResourceBundle(code, namespace, resources, true, true)
  }
  if (!isBundledUiLanguage(code)) currentBundled = [...currentBundled, code as UiLanguage]
}

/**
 * Tests only: registers a language, applies it unless `apply` is false, and returns the reset a
 * story's `beforeEach` hands back as its cleanup.
 */
export function __withTestUiLanguage(
  code: string,
  namespaces: Readonly<Record<string, Record<string, unknown>>>,
  { apply = true }: { apply?: boolean } = {},
): () => void {
  __addTestUiLanguage(code, namespaces)
  if (apply) applyUiLanguage(code)
  return __resetUiLanguages
}

/** Tests only: drops test languages and applies 'en'. */
export function __resetUiLanguages(): void {
  for (const { code, namespace, shipped } of testRegistrations) {
    i18n.removeResourceBundle(code, namespace)
    if (shipped !== undefined) i18n.addResourceBundle(code, namespace, shipped, false, true)
  }
  testRegistrations.length = 0
  // removeResourceBundle drops the namespace for every language; the shipped bundles still use it.
  void i18n.loadNamespaces(Object.keys(i18n.getDataByLanguage(FALLBACK_UI_LANGUAGE) ?? {}))
  currentBundled = SHIPPED
  applyUiLanguage(FALLBACK_UI_LANGUAGE)
}
