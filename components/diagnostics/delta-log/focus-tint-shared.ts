import type { ReactNode } from 'react'

/** How long an arrival's row stays tinted: `hub-tint`'s duration on web. */
export const FOCUS_TINT_MS = 1500

export type FocusTintProps = { active: boolean; children: ReactNode }
