// Context groups drive include-compatibility (a template or macro in group G may
// include only G-tagged or `staticContent` macros) and editor variable awareness.
export const CONTEXT_GROUPS = [
  'generationContext',
  'classifierContext',
  'wizard',
  'chapter',
  'staticContent',
] as const
export type ContextGroup = (typeof CONTEXT_GROUPS)[number]

/**
 * A template's two Liquid sources: a stable system half and a per-call user half
 * (architecture.md → System and user halves).
 */
export type TemplateSources = { readonly system: string; readonly user: string }

export type TemplateEntry = TemplateSources & { readonly group: ContextGroup }

export type MacroEntry = {
  readonly group: ContextGroup
  readonly source: string
}

export type Pack = {
  templates: Readonly<Record<string, TemplateEntry>>
  macros: Readonly<Record<string, MacroEntry>>
}

/** Both halves as rendered, untrimmed. `system` may be blank; `user` never is. */
export type RenderedPrompt = { readonly system: string; readonly user: string }

/**
 * The ids a template's `section` tag may name (architecture.md → Prompt sections), in the order the
 * reader lists them. Text no section holds is `other`.
 */
export const PROMPT_SECTION_IDS = [
  'instructions',
  'setup',
  'roster',
  'scene',
  'places',
  'entities',
  'lore',
  'happenings',
  'threads',
  'chapters',
  'history',
  'output',
] as const
export type PromptSectionId = (typeof PROMPT_SECTION_IDS)[number]

/**
 * One half split by section (architecture.md → Prompt sections): each named section's own text, the
 * innermost section owning nested text, and `unnamed`, the text no known section holds. Their lengths
 * add up to the half's.
 */
export type HalfSections = {
  readonly named: readonly { readonly id: PromptSectionId; readonly text: string }[]
  readonly unnamed: readonly string[]
}

export type SectionedPrompt = RenderedPrompt & {
  readonly sections: { readonly system: HalfSections; readonly user: HalfSections }
}

/** Where an include sits: a template, in either half, or a macro. */
export type IncludeSource =
  | { templateId: string; templateGroup: ContextGroup; sourceMacroId?: never }
  | { sourceMacroId: string; sourceMacroGroup: ContextGroup; templateId?: never }

export type IncludeViolation =
  | (IncludeSource & { reason: 'missing-macro'; macroId: string })
  | (IncludeSource & { reason: 'group-mismatch'; macroId: string; macroGroup: ContextGroup })
  /** The macros around the cycle in include order, starting from the smallest id. */
  | { reason: 'include-cycle'; cycle: readonly string[] }
