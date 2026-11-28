export const CUSTOM_THEME_ID = 'custom'
const SCOPE = `[data-theme='${CUSTOM_THEME_ID}']`

/** The colours the in-app editor offers; everything else is edited through an exported file. */
export const CUSTOM_COLORS = [
  { name: '--background', label: 'Background' },
  { name: '--card', label: 'Cards & panels' },
  { name: '--muted', label: 'Bars & tabs' },
  { name: '--secondary', label: 'Tags & small buttons' },
  { name: '--foreground', label: 'Text' },
  { name: '--muted-foreground', label: 'Muted text' },
  { name: '--border', label: 'Borders' },
  { name: '--primary', label: 'Primary' },
  { name: '--primary-foreground', label: 'Text on primary' },
] as const

export type CustomColorName = (typeof CUSTOM_COLORS)[number]['name']

const isCustomColorName = (name: string): name is CustomColorName =>
  CUSTOM_COLORS.some((c) => c.name === name)

/** The older semantic variables each picker also sets, so both colour layers follow it. */
const LINKED: Record<CustomColorName, string[]> = {
  '--background': ['--bg-primary'],
  '--card': ['--bg-secondary', '--popover'],
  '--muted': ['--bg-tertiary', '--accent'],
  '--secondary': [],
  '--foreground': [
    '--text-primary',
    '--text-secondary',
    '--card-foreground',
    '--popover-foreground',
    '--secondary-foreground',
    '--accent-foreground',
  ],
  '--muted-foreground': ['--text-muted'],
  '--border': ['--border-primary', '--border-secondary', '--input'],
  '--primary': ['--text-accent', '--ring'],
  '--primary-foreground': [],
}

/** The utility classes, numbered in dark-theme terms, that each picker repaints once it is set. */
const UTILITY_ROLES = [
  ['bg', 'surface', [950, 900], '--background'],
  ['bg', 'surface', [850, 800], '--card'],
  ['bg', 'surface', [700, 600, 500, 400], '--muted'],
  ['text', 'surface', [50, 100, 200], '--foreground'],
  ['text', 'surface', [300, 400, 500, 600, 700], '--muted-foreground'],
  ['border', 'surface', [500, 600, 700, 800], '--border'],
  ['bg', 'accent', [500, 600, 700, 800], '--primary'],
  ['text', 'accent', [200, 300, 400, 500, 600], '--primary'],
  ['border', 'accent', [400, 500, 600, 700], '--primary'],
] as const

const PROPERTY = { bg: 'background-color', text: 'color', border: 'border-color' } as const

/** The picker that owns a `surface-*` or `accent-*` utility selector, with any variant, or null. */
export function utilityRole(selector: string): CustomColorName | null {
  const m = selector.match(
    /^\S+ \.(?:[\w-]+\\:)*(bg|text|border)-(surface|accent)-(\d+)(?::[\w-]+)?$/,
  )
  if (!m) return null
  const shade = Number(m[3])
  const row = UTILITY_ROLES.find(
    ([prefix, scale, shades]) =>
      prefix === m[1] && scale === m[2] && (shades as readonly number[]).includes(shade),
  )
  return row?.[3] ?? null
}

/**
 * The utilities of the pickers that are set, in Tailwind's utilities layer at the specificity of a
 * bare utility, so `hover:` and other variants still win over them.
 */
function utilityRules(roles: ReadonlySet<CustomColorName>): string {
  const rules = UTILITY_ROLES.filter(([, , , role]) => roles.has(role)).map(
    ([prefix, scale, shades, role]) =>
      `  ${shades.map((n) => `:where(${SCOPE}) .${prefix}-${scale}-${n}`).join(', ')} {\n    ${PROPERTY[prefix]}: var(${role});\n  }`,
  )
  // A theme's !important placeholder colours are dropped with the pickers; this restores one.
  if (roles.has('--muted-foreground')) {
    rules.push(`  :where(${SCOPE}) ::placeholder {\n    color: var(--muted-foreground);\n  }`)
  }
  return rules.length ? `@layer utilities {\n${rules.join('\n')}\n}\n` : ''
}

const THEME_ATTR = /\[data-theme=(["']?)[^\]"']*\1\]/g

/** A built-in theme's source with its selector pointed at the Custom theme. */
export function renameThemeSelector(css: string): string {
  return css.replace(THEME_ATTR, SCOPE)
}

/** Index of the first top-level occurrence of a char matching `test`, or -1. */
function topLevelIndex(s: string, test: (ch: string) => boolean, from = 0): number {
  let depth = 0
  for (let i = from; i < s.length; i++) {
    const ch = s[i]
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && test(ch)) return i
  }
  return -1
}

function splitSelectorList(list: string): string[] {
  const parts: string[] = []
  let start = 0
  for (let i; (i = topLevelIndex(list, (ch) => ch === ',', start)) !== -1; start = i + 1) {
    parts.push(list.slice(start, i))
  }
  parts.push(list.slice(start))
  return parts.map((p) => p.trim()).filter(Boolean)
}

/**
 * Confine a selector list to the Custom theme, so an imported file can only style the app while
 * Custom is active. Selectors on the root element get the attribute; the rest become descendants.
 */
export function scopeSelector(list: string): string {
  return splitSelectorList(list)
    .map((sel) => {
      if (sel.match(THEME_ATTR)) return sel.replace(THEME_ATTR, SCOPE)
      const end = topLevelIndex(sel, (ch) => /[\s>+~]/.test(ch))
      const first = end === -1 ? sel : sel.slice(0, end)
      if (!/^(?::root|html|\.dark)(?![\w\\-])/.test(first)) return `${SCOPE} ${sel}`
      const pseudo = first.indexOf('::')
      const at = pseudo === -1 ? first.length : pseudo
      return sel.slice(0, at) + SCOPE + sel.slice(at)
    })
    .join(', ')
}

const EDITOR_MARK =
  '/* Colours set in Aventura. Rewritten whenever a colour is picked: edit outside this block. */'
const EDITOR_END = '/* End of colours set in Aventura */'
// Without its end marker, the block is taken to be the mark and the one rule after it.
const EDITOR_BLOCK =
  /\/\* Colours set in Aventura(?:[\s\S]*?\/\* End of colours set in Aventura \*\/|[^*]*\*\/\s*[^{}]*\{[^}]*\})\n?/
const DECLARATION = /(--[\w-]+)\s*:\s*([^;}]+);/g

/** The colours set through the in-app editor, read from the first rule of the block it adds. */
export function readEditorColors(css: string): Map<CustomColorName, string> {
  const block = css.match(EDITOR_BLOCK)?.[0] ?? ''
  const rootRule = block.slice(0, block.indexOf('}') + 1)
  const colors = new Map<CustomColorName, string>()
  for (const [, name, value] of rootRule.matchAll(DECLARATION)) {
    if (isCustomColorName(name)) colors.set(name, value.trim())
  }
  return colors
}

/** The sheet with one editor colour set; the editor's block is added at the end the first time. */
export function withEditorColor(css: string, name: CustomColorName, value: string): string {
  const colors = readEditorColors(css).set(name, value)
  const lines = Array.from(colors, ([n, v]) => [n, ...LINKED[n]].map((m) => `  ${m}: ${v};`))
    .flat()
    .join('\n')
  // `:root` matches the specificity `scopeSelector` gives imported root rules, so the later block wins.
  const block = `${EDITOR_MARK}\n:root${SCOPE} {\n${lines}\n}\n${utilityRules(new Set(colors.keys()))}${EDITOR_END}\n`
  return EDITOR_BLOCK.test(css)
    ? css.replace(EDITOR_BLOCK, () => block)
    : `${css.trimEnd()}\n\n${block}`
}

/** Whether a `#rrggbb` colour is dark enough to need the dark variants (relative luminance). */
export function isDarkHex(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18
}

const themeSources = import.meta.glob<string>('./*.css', { query: '?raw', import: 'default' })

/** A built-in theme's source, or null if there is no file for that id. */
export async function loadThemeCss(id: string): Promise<string | null> {
  const load = themeSources[`./${id}.css`]
  return load ? load() : null
}

const COLOR_PROPERTY = /color$|^background/
const REMOTE_URL = /url\(\s*(?!['"]?data:)|image-set\(/i

/** Outside utility rules, the pickers a forced colour property stands in for. */
const FORCED_OWNERS: [RegExp, CustomColorName[]][] = [
  [/^background/, ['--background', '--card', '--muted']],
  [/^border.*color$/, ['--border']],
  [/^color$/, ['--foreground', '--muted-foreground']],
  [/color$/, ['--primary']],
]

/** The pickers whose colour an `!important` `property` in a rule on `selector` would hide. */
export function forcedOwners(selector: string, property: string): readonly CustomColorName[] {
  const role = utilityRole(selector)
  if (role) return [role]
  if (selector.includes('::placeholder')) return ['--muted-foreground']
  return FORCED_OWNERS.find(([pattern]) => pattern.test(property))?.[1] ?? []
}

/**
 * Scope every rule to the Custom theme. With pickers set, also drop the theme's overrides they
 * replace: its utility rules and variables for those pickers, and `!important` colours that would
 * hide them.
 */
function scopeRules(
  rules: CSSStyleSheet | CSSGroupingRule,
  roles: ReadonlySet<CustomColorName>,
  parent?: string[],
) {
  const variables = new Set([...roles].flatMap((role) => [role, ...LINKED[role]]))
  const dropReplaced = (style: CSSStyleDeclaration, selectors: string[]) => {
    for (const property of Array.from(style)) {
      const hides =
        style.getPropertyPriority(property) === 'important' &&
        COLOR_PROPERTY.test(property) &&
        selectors.some((s) => forcedOwners(s, property).some((role) => roles.has(role)))
      if (variables.has(property) || hides) style.removeProperty(property)
    }
  }
  for (let i = rules.cssRules.length - 1; i >= 0; i--) {
    const rule = rules.cssRules[i]
    if (rule instanceof CSSStyleRule) {
      // A nested rule is relative to its parent, which is already scoped.
      if (!parent) rule.selectorText = scopeSelector(rule.selectorText)
      const selectors = splitSelectorList(rule.selectorText)
      // An assignment the parser rejects is ignored, which would leave the rule unscoped.
      const scoped = !!parent || selectors.every((s) => s.includes('data-theme'))
      const replaced = selectors.every((s) => {
        const role = utilityRole(s)
        return role !== null && roles.has(role)
      })
      if (!scoped || replaced) {
        rules.deleteRule(i)
        continue
      }
      dropReplaced(rule.style, selectors)
      // Browsers without CSS nesting give a style rule no cssRules.
      if ('cssRules' in rule) scopeRules(rule, roles, selectors)
    } else if (rule instanceof CSSGroupingRule) {
      scopeRules(rule, roles, parent)
    } else if (parent && 'style' in rule && rule.style instanceof CSSStyleDeclaration) {
      // Declarations written after a nested rule, which belong to the parent.
      dropReplaced(rule.style, parent)
    } else if (!(
      rule instanceof CSSKeyframesRule ||
      rule instanceof CSSFontFaceRule ||
      rule instanceof CSSNamespaceRule
    )) {
      // A namespace rule can't be deleted while other rules follow it, and is harmless.
      rules.deleteRule(i)
    }
  }
}

/** Drop every declaration, at any depth, that would load a resource from outside the file. */
function stripRemote(rule: CSSStyleSheet | CSSRule) {
  if ('style' in rule && rule.style instanceof CSSStyleDeclaration) {
    const { style } = rule
    for (const property of Array.from(style)) {
      if (REMOTE_URL.test(style.getPropertyValue(property))) style.removeProperty(property)
    }
    // A shorthand holding var() lists its longhands with empty values, so only cssText shows a url.
    if (REMOTE_URL.test(style.cssText)) style.cssText = ''
  }
  if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) {
    for (const child of Array.from(rule.cssRules)) stripRemote(child)
  }
}

function scopedSheet(css: string, roles: ReadonlySet<CustomColorName>): CSSStyleSheet {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  scopeRules(sheet, roles)
  stripRemote(sheet)
  return sheet
}

/** Whether `css` keeps any rule once scoped, so it can stand as the Custom theme. */
export function hasStyles(css: string): boolean {
  return Array.from(scopedSheet(css, new Set()).cssRules).some(
    (rule) => !(rule instanceof CSSNamespaceRule),
  )
}

let attached: CSSStyleSheet[] = []
let base: { key: string; sheet: CSSStyleSheet } | null = null

/**
 * Attach `css`, scoped to the Custom theme, replacing any sheet attached before. The editor's block
 * is its own sheet after the rest, so a picker drag rebuilds only that.
 */
export function attachCustomTheme(css: string) {
  const block = css.match(EDITOR_BLOCK)?.[0] ?? ''
  const roles = new Set(readEditorColors(css).keys())
  const rest = css.replace(EDITOR_BLOCK, '')
  const key = `${[...roles].join()}\n${rest}`
  if (base?.key !== key) base = { key, sheet: scopedSheet(rest, roles) }
  const sheets = [base.sheet, scopedSheet(block, new Set())]
  document.adoptedStyleSheets = [
    ...document.adoptedStyleSheets.filter((s) => !attached.includes(s)),
    ...sheets,
  ]
  attached = sheets
}

export function detachCustomTheme() {
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !attached.includes(s))
  attached = []
}

let canvas: CanvasRenderingContext2D | null = null

/** Any CSS colour as sRGB `#rrggbb` (alpha dropped), or null if the browser can't parse it. */
export function cssColorToHex(value: string): string | null {
  canvas ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvas || !value) return null
  // An invalid value leaves fillStyle as it was, so it fails to replace either of two sentinels.
  const ctx = canvas
  const kept = ['#010203', '#030201'].every((sentinel) => {
    ctx.fillStyle = sentinel
    ctx.fillStyle = value
    return ctx.fillStyle === sentinel
  })
  if (kept) return null
  // Painting a pixel converts oklch, lab and display-p3 alike, which the fillStyle text does not.
  canvas.clearRect(0, 0, 1, 1)
  canvas.fillRect(0, 0, 1, 1)
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}
