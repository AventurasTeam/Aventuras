import { t } from '@/lib/i18n'

/** Stands where a figure wasn't recorded. */
const MISSING = '–'

/**
 * A funnel's `tokens_used` or `type_budget`, null where a bad budget left none: the figure is not
 * finite on a payload never stored, and null on a stored one.
 */
export function storedFigure(figure: number | null): number | null {
  return Number.isFinite(figure) ? figure : null
}

export type Line = {
  text: string
  /** What a screen reader hears in the text's place; set only where a figure is missing. */
  spoken?: string
}

/** Words a line over figures that may be missing, each handed to `word` already formatted. */
export function figureLine<K extends string>(
  figures: Readonly<Record<K, number | null>>,
  word: (worded: Record<K, string>) => string,
  /** What a missing figure is spoken as. Default: `probe.sections.notRecorded`. */
  missingSpoken: string = t('diagnostics:probe.sections.notRecorded'),
): Line {
  const entries = Object.entries(figures) as [K, number | null][]
  const wordedWith = (missing: string) =>
    word(
      Object.fromEntries(
        entries.map(([name, n]) => [
          name,
          n === null ? missing : t('diagnostics:probe.sections.figure', { n }),
        ]),
      ) as Record<K, string>,
    )
  const text = wordedWith(MISSING)
  return entries.every(([, n]) => n !== null)
    ? { text }
    : { text, spoken: wordedWith(missingSpoken) }
}
