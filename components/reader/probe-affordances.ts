import { DEEP_CAPTURE_OFFERED } from '@/lib/probe'

/** What the reader shows of the probe: the per-entry action, and the `Deep` box beside Send. */
export function probeAffordances(
  gates: { diagnosticsOn: boolean; probeOn: boolean },
  deepOffered: boolean = DEEP_CAPTURE_OFFERED,
): { action: boolean; deep: boolean } {
  const action = gates.diagnosticsOn && gates.probeOn
  return { action, deep: action && deepOffered }
}
