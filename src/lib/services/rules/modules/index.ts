import type { AnyRulesModule } from '../host/module'
import { coreModule } from './core'

/** Every module the app ships. Adding or removing a module is one line here. */
export const RULES_MODULES = [coreModule] as const satisfies readonly AnyRulesModule[]
