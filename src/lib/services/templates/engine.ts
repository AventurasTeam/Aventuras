/**
 * Template Engine - LiquidJS Wrapper
 *
 * Wraps LiquidJS to provide safe template rendering with error handling.
 * Templates use Jinja-like syntax: {{ variables }}, {% if %}, {% for %}, and filters.
 */

import { Liquid } from 'liquidjs'
import type { TemplateContext } from './types'
import { createLogger } from '#lib/log.ts'

const log = createLogger('TemplateEngine')

/**
 * Template Engine class
 * Provides safe template rendering and parsing functionality.
 */
class TemplateEngine {
  private liquid: Liquid

  constructor() {
    // Configure LiquidJS instance
    this.liquid = new Liquid({
      // Unknown filters should error (caught in validation, not render)
      strictFilters: true,
      // We handle unknown variables ourselves - empty string at render time
      strictVariables: false,
      // No global variables - all passed per-render
      globals: {},
      // Use JavaScript truthiness for conditionals (more intuitive)
      jsTruthy: true,
      // No file system access - templates are standalone strings
      // (no root, layouts, partials, or extname configured)
    })
  }

  /**
   * Render a template with the given context
   *
   * This is the one-pass render: one template string + one context object = one output string.
   * Never throws — returns null on error so callers can distinguish render failures
   * from intentionally empty templates.
   *
   * @param template - Template string with LiquidJS syntax
   * @param context - Flat context object with variable values
   * @returns Rendered string, or null on render error
   */
  render(template: string, context: TemplateContext): string | null {
    try {
      return this.liquid.parseAndRenderSync(template, context)
    } catch (error) {
      log('render error', { error, template: template.substring(0, 100) })
      return null
    }
  }

  /**
   * Parse a template to check for syntax errors
   *
   * Used by the validator for syntax checking.
   * Does NOT catch errors silently - this is the validation path, not the render path.
   *
   * @param template - Template string to parse
   * @returns Success status and optional error message
   */
  parseTemplate(template: string): { success: boolean; error?: string } {
    try {
      this.liquid.parse(template)
      return { success: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false, error: message }
    }
  }

  /**
   * Every top-level name the template reads, as the parser sees them, its own locals included: a
   * read after a conditional `assign` may still reach the context. Comments, raw blocks, string
   * literals and bare `assign`/`capture` targets are excluded. `null` if it does not parse.
   */
  readVariables(template: string): string[] | null {
    try {
      return this.liquid.variablesSync(template)
    } catch {
      return null
    }
  }

  /**
   * Top-level names the template reads and does not define itself: loop variables and names it
   * assigns are left out, so this is what the context must supply. `null` if it does not parse.
   */
  outsideVariables(template: string): string[] | null {
    try {
      return this.liquid.globalVariablesSync(template)
    } catch {
      return null
    }
  }
}

/**
 * Singleton template engine instance
 * Use this throughout the application for template rendering.
 */
export const templateEngine = new TemplateEngine()
