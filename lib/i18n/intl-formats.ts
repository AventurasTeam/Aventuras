import type { i18n as I18n } from 'i18next'

// What each constructor reads of what i18next hands over: all of a `t()` call's options, values too.
const DATE_OPTIONS = [
  'calendar',
  'dateStyle',
  'day',
  'dayPeriod',
  'era',
  'formatMatcher',
  'fractionalSecondDigits',
  'hour',
  'hour12',
  'hourCycle',
  'localeMatcher',
  'minute',
  'month',
  'numberingSystem',
  'second',
  'timeStyle',
  'timeZone',
  'timeZoneName',
  'weekday',
  'year',
] as const satisfies readonly (keyof Intl.DateTimeFormatOptions)[]

// Not in this TypeScript's `NumberFormatOptions`, though the runtime reads them.
type RoundingOption =
  | 'roundingIncrement'
  | 'roundingMode'
  | 'roundingPriority'
  | 'trailingZeroDisplay'

const NUMBER_OPTIONS = [
  'compactDisplay',
  'currency',
  'currencyDisplay',
  'currencySign',
  'localeMatcher',
  'maximumFractionDigits',
  'maximumSignificantDigits',
  'minimumFractionDigits',
  'minimumIntegerDigits',
  'minimumSignificantDigits',
  'notation',
  'numberingSystem',
  'roundingIncrement',
  'roundingMode',
  'roundingPriority',
  'signDisplay',
  'style',
  'trailingZeroDisplay',
  'unit',
  'unitDisplay',
  'useGrouping',
] as const satisfies readonly (keyof Intl.NumberFormatOptions | RoundingOption)[]

/** One formatter per locale and options. */
function keptBy<F>(
  names: readonly string[],
  build: (locale: string | undefined, options: object) => F,
): (locale: string | undefined, handed: Readonly<Record<string, unknown>>) => F {
  const kept = new Map<string, F>()
  return (locale, handed) => {
    const options = Object.fromEntries(
      names.flatMap((name) => (handed[name] === undefined ? [] : [[name, handed[name]]])),
    )
    const key = `${locale} ${JSON.stringify(options)}`
    let formatter = kept.get(key)
    if (formatter === undefined) {
      formatter = build(locale, options)
      kept.set(key, formatter)
    }
    return formatter
  }
}

/**
 * Replaces i18next's `datetime` and `number`, whose own cache keys on the values as well, so it
 * keeps a formatter for every distinct date and number for good.
 */
export function addIntlFormats(instance: I18n): void {
  const dates = keptBy(DATE_OPTIONS, (locale, options) => new Intl.DateTimeFormat(locale, options))
  const numbers = keptBy(
    NUMBER_OPTIONS,
    (locale, options) => new Intl.NumberFormat(locale, options),
  )
  const { formatter } = instance.services
  formatter?.add('datetime', (value, locale, options) => dates(locale, options).format(value))
  formatter?.add('number', (value, locale, options) => numbers(locale, options).format(value))
}
