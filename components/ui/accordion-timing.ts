// Apart from accordion.tsx, whose primitives don't load under the unit project's Node, and which
// unit tests mock.

/** The expand and collapse: native's frame transition, and web's keyframes (tailwind.config.js). */
export const ACCORDION_TRANSITION_MS = 200

const ACCORDION_ANIMATION_NAMES: readonly string[] = ['accordion-down', 'accordion-up']

/** Whether a running CSS animation is an accordion's expand or collapse, on web. */
export function isAccordionAnimation(animationName: string): boolean {
  return ACCORDION_ANIMATION_NAMES.includes(animationName)
}
