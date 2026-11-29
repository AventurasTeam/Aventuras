import type { Component } from 'svelte'
import type {
  CreationChoices,
  ModuleId,
  Ruleset,
  RulesActor,
  RulesMetadata,
} from '#lib/services/rules/index.ts'
import CoreSheet from './modules/core/CoreSheet.svelte'
import CoreCreation from './modules/core/CoreCreation.svelte'

export interface SheetSectionProps {
  actor: RulesActor
  ruleset: Ruleset
  /** Saves the character's whole rules data with this section's change in it. */
  onChange: (rules: RulesMetadata) => void
}

export interface CreationSectionProps {
  ruleset: Ruleset
  choices: CreationChoices
  onChoicesChange: (choices: CreationChoices) => void
}

export interface ModuleUi {
  sheet?: Component<SheetSectionProps>
  creation?: Component<CreationSectionProps>
}

/** A module's UI, by id. A module with no entry has no UI; adding one is one line here. */
export const MODULE_UI: Partial<Record<ModuleId, ModuleUi>> = {
  core: { sheet: CoreSheet, creation: CoreCreation },
}

export function sheetSections(ruleset: Ruleset) {
  return ruleset.modules.flatMap((module) => {
    const component = MODULE_UI[module.id]?.sheet
    return component ? [{ id: module.id, component }] : []
  })
}

export function creationSections(ruleset: Ruleset) {
  return ruleset.modules.flatMap((module) => {
    const component = MODULE_UI[module.id]?.creation
    return component ? [{ id: module.id, component }] : []
  })
}
