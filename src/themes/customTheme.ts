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

type UtilityRole = readonly [
  prefix: 'bg' | 'text' | 'border',
  scale: 'surface' | 'accent',
  shades: readonly number[],
  role: CustomColorName,
]

/** The utility classes, numbered in dark-theme terms, that each picker repaints once it is set. */
const UTILITY_ROLES: readonly UtilityRole[] = [
  ['bg', 'surface', [950, 900], '--background'],
  ['bg', 'surface', [850, 800], '--card'],
  ['bg', 'surface', [700, 600, 500, 400], '--muted'],
  ['text', 'surface', [50, 100, 200], '--foreground'],
  ['text', 'surface', [300, 400, 500, 600, 700], '--muted-foreground'],
  ['border', 'surface', [500, 600, 700, 800], '--border'],
  ['bg', 'accent', [500, 600, 700, 800], '--primary'],
  ['text', 'accent', [200, 300, 400, 500, 600], '--primary'],
  ['border', 'accent', [400, 500, 600, 700], '--primary'],
]

const rowOf = (prefix: string, scale: string, shade: number) =>
  UTILITY_ROLES.find(([p, sc, shades]) => p === prefix && sc === scale && shades.includes(shade))

const roleOf = (prefix: string, scale: string, shade: number) =>
  rowOf(prefix, scale, shade)?.[3] ?? null

/** The properties each utility prefix colours. */
const PREFIX_PROPERTY: Record<UtilityRole[0], RegExp> = {
  bg: /^background/,
  text: /^color$/,
  border: /^border(?:-\w+)*-color$/,
}

/** The `surface-*` or `accent-*` utility a selector is on, with any variant or opacity, or null. */
function utilityOf(selector: string) {
  const m = selector.match(
    /^\S+ \.(?:[\w-]+\\:)*(bg|text|border)-(surface|accent)-(\d+)(?:\\\/\d+)?(?::[\w-]+)?$/,
  )
  const row = m && rowOf(m[1], m[2], Number(m[3]))
  return row ? { role: row[3], property: PREFIX_PROPERTY[row[0]] } : null
}

/** The picker that owns a `surface-*` or `accent-*` utility selector, with any variant, or null. */
export function utilityRole(selector: string): CustomColorName | null {
  return utilityOf(selector)?.role ?? null
}

type AppUtility = { role: CustomColorName; palette: string; css: string; variant: boolean }
let appUtilities: AppUtility[] | undefined

/**
 * Tailwind's compiled rules for every `surface-*` and `accent-*` utility the app uses, with any
 * variant or opacity, in their at-rule wrappers and in source order.
 */
function scanAppUtilities(): AppUtility[] {
  const found: AppUtility[] = []
  const walk = (rules: CSSRuleList, wrap: (css: string) => string) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        const token = rule.selectorText.match(/^\.((?:[\w-]|\\.)+)/)?.[1]
        const name = token?.replace(/\\(.)/g, '$1')
        const m = name?.match(/(?:^|:)(bg|text|border)-(surface|accent)-(\d+)(?:\/\d+)?$/)
        const role = m && roleOf(m[1], m[2], Number(m[3]))
        if (m && role && !rule.selectorText.includes(',')) {
          const css = wrap(`:where(${SCOPE}) ${rule.cssText}`)
          const variant = (name ?? '').includes(':') || rule.selectorText !== `.${token}`
          found.push({ role, palette: `var(--color-${m[2]}-${m[3]})`, css, variant })
        }
      } else if (rule instanceof CSSMediaRule) {
        walk(rule.cssRules, (css) => wrap(`@media ${rule.conditionText} {\n${css}\n}`))
      } else if (rule instanceof CSSSupportsRule) {
        walk(rule.cssRules, (css) => wrap(`@supports ${rule.conditionText} {\n${css}\n}`))
      } else if (rule instanceof CSSLayerBlockRule) {
        walk(rule.cssRules, wrap)
      } else if (rule instanceof CSSImportRule && rule.styleSheet) {
        walk(rule.styleSheet.cssRules, wrap)
      }
    }
  }
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules, (css) => css)
    } catch {
      // A cross-origin sheet (a web font's) can't be read, and holds no utilities.
    }
  }
  return found
}

/**
 * The app's utilities for the pickers that are set, repainted with the picker's colour. A bare
 * utility sits in Tailwind's utilities layer after Tailwind's own, so any variant still beats it; a
 * set picker's bare utility does win over an unset one's media variant (`md:`) on the same element.
 * Variants are unlayered, so a hover colour also beats a theme's unlayered override of the base.
 */
function utilitySheet(roles: ReadonlySet<CustomColorName>): CSSStyleSheet {
  // An empty scan isn't kept, so a sheet that wasn't readable yet is found next time.
  appUtilities = appUtilities?.length ? appUtilities : scanAppUtilities()
  const set = appUtilities.filter(({ role }) => roles.has(role))
  const recolor = ({ role, palette, css }: AppUtility) => css.replaceAll(palette, `var(${role})`)
  const bare = set.filter((u) => !u.variant).map(recolor)
  // A theme's !important placeholder colours are dropped with the pickers; this restores one.
  if (roles.has('--muted-foreground')) {
    bare.push(`:where(${SCOPE}) ::placeholder { color: var(--muted-foreground); }`)
  }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(
    [
      bare.length ? `@layer utilities {\n${bare.join('\n')}\n}` : '',
      ...set.filter((u) => u.variant).map(recolor),
    ].join('\n'),
  )
  return sheet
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

function splitSelectorList(list: string, separator = ','): string[] {
  const parts: string[] = []
  let start = 0
  for (let i; (i = topLevelIndex(list, (ch) => ch === separator, start)) !== -1; start = i + 1) {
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
  '/* Colours set in Aventuras. Rewritten whenever a colour is picked: edit outside this block. */'
const EDITOR_END = '/* End of colours set in Aventuras */'
const EDITOR_BLOCK =
  /\/\* Colours set in Aventuras\.[\s\S]*?\/\* End of colours set in Aventuras \*\/\n?/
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
  const block = `${EDITOR_MARK}\n:root${SCOPE} {\n${lines}\n}\n${EDITOR_END}\n`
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
const STRING = /(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1?/g
// After masking, a data: URL is `url(data:…)` or `url("data:")`.
const REMOTE_URL = /(?:url|src)\(\s*(?!"data:"|data:)/i
const IMAGE_SET = /image-set\(((?:[^()]|\([^()]*\))*)\)/gi

/** Whether a value loads from outside the file, with CSS escapes such as `\75 rl(` decoded. */
export function isRemote(value: string): boolean {
  // Strings are emptied first, so nothing inside one, such as a data: SVG's own url(), reads as CSS.
  const masked = value.replace(STRING, (s) => (/^.data:/i.test(s) ? '"data:"' : '""'))
  const decoded = masked
    .replace(/\\([\da-f]{1,6})\s?/gi, (_, hex: string) =>
      String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)),
    )
    .replace(/\\(.)/g, '$1')
  if (REMOTE_URL.test(decoded)) return true
  // image-set() also takes bare strings as images, and var() can hand it one: anything but a data:
  // URL is remote.
  return Array.from(decoded.matchAll(IMAGE_SET)).some(([, candidates]) =>
    /['"]|var\(/i.test(candidates.replace(/type\([^)]*\)|(['"])data:[^'"]*\1/gi, '')),
  )
}

/** Outside utility rules, the picker a forced colour property stands in for. */
const FORCED_OWNERS: [RegExp, CustomColorName][] = [
  [/^background/, '--background'],
  [/^border.*color$/, '--border'],
  [/^color$/, '--foreground'],
  [/color$/, '--primary'],
]

const TRANSLUCENT =
  /transparent|(?:rgba|hsla)\([^)]*,\s*0?\.\d+\s*\)|\/\s*(?:0?\.\d+|\d{1,2}(?:\.\d+)?%)\s*\)/i

/** The pickers whose colour an `!important` `property: value` in a rule on `selector` would hide. */
export function forcedOwners(
  selector: string,
  property: string,
  value = '',
): readonly CustomColorName[] {
  // A utility's picker owns only the property it colours; anything else in its rule is general.
  const utility = utilityOf(selector)
  if (utility?.property.test(property)) return [utility.role]
  // `[class*='bg-surface-900\/']` names one shade; `[class*='bg-surface']` names them all.
  const named = selector.match(/\[class\*=['"]?(bg|text|border)-(surface|accent)(?:-(\d+))?/)
  if (named) {
    return UTILITY_ROLES.filter(
      ([prefix, scale, shades]) =>
        prefix === named[1] && scale === named[2] && (!named[3] || shades.includes(+named[3])),
    ).map(([, , , owner]) => owner)
  }
  if (selector.includes('::placeholder')) return ['--muted-foreground']
  const owner = FORCED_OWNERS.find(([pattern]) => pattern.test(property))?.[1]
  if (!owner) return []
  // A see-through background tints whatever lies under it, like a card, not the page.
  return [owner === '--background' && TRANSLUCENT.test(value) ? '--card' : owner]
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
  const dropReplaced = (style: CSSStyleDeclaration, selectors: string[], replaced?: RegExp) => {
    for (const property of Array.from(style)) {
      const color = COLOR_PROPERTY.test(property)
      const hides =
        color &&
        style.getPropertyPriority(property) === 'important' &&
        selectors.some((s) =>
          forcedOwners(s, property, style.getPropertyValue(property)).some((role) =>
            roles.has(role),
          ),
        )
      if (variables.has(property) || replaced?.test(property) || hides) {
        style.removeProperty(property)
      }
    }
  }
  // On one utility whose picker is set, the property it colours gives way to the picker's.
  const replacedProperty = (selectors: string[]) => {
    const utility = selectors.length === 1 ? utilityOf(selectors[0]) : null
    return utility && roles.has(utility.role) ? utility.property : undefined
  }
  for (let i = rules.cssRules.length - 1; i >= 0; i--) {
    const rule = rules.cssRules[i]
    if (rule instanceof CSSStyleRule) {
      // A nested rule is relative to its parent, which is already scoped.
      if (!parent) rule.selectorText = scopeSelector(rule.selectorText)
      const selectors = splitSelectorList(rule.selectorText)
      // An assignment the parser rejects is ignored, which would leave the rule unscoped.
      const scoped = !!parent || selectors.every((s) => s.includes('data-theme'))
      if (!scoped) {
        rules.deleteRule(i)
        continue
      }
      // The selectors of a list can belong to different pickers, so each gets its own copy of the
      // declarations. Nested rules stay under the whole list, whose specificity `&` takes.
      if (roles.size > 0 && selectors.length > 1 && rule.style.length > 0) {
        const declarations = rule.style.cssText
        const nested = 'cssRules' in rule && rule.cssRules.length > 0
        if (nested) rule.style.cssText = ''
        else rules.deleteRule(i)
        for (const selector of selectors.toReversed()) {
          rules.insertRule(`${selector} { ${declarations} }`, i)
        }
        i += selectors.length + (nested ? 1 : 0)
        continue
      }
      // A nested selector is read as the full selector it stands for, `&` being its parent.
      const full = parent
        ? parent.flatMap((p) =>
            selectors.map((s) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`)),
          )
        : selectors
      dropReplaced(rule.style, full, replacedProperty(full))
      // Browsers without CSS nesting give a style rule no cssRules.
      if ('cssRules' in rule) scopeRules(rule, roles, full)
    } else if (rule instanceof CSSGroupingRule) {
      scopeRules(rule, roles, parent)
    } else if (parent && 'style' in rule && rule.style instanceof CSSStyleDeclaration) {
      // Declarations written after a nested rule, which belong to the parent.
      dropReplaced(rule.style, parent, replacedProperty(parent))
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
      if (isRemote(style.getPropertyValue(property))) style.removeProperty(property)
    }
    // A shorthand holding var() lists its longhands with empty values, so only cssText shows a url.
    for (const declaration of isRemote(style.cssText)
      ? splitSelectorList(style.cssText, ';')
      : []) {
      if (isRemote(declaration))
        style.removeProperty(declaration.slice(0, declaration.indexOf(':')).trim())
    }
    if (isRemote(style.cssText)) style.cssText = ''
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
let base: { key: string; sheets: CSSStyleSheet[] } | null = null

/**
 * Attach `css`, scoped to the Custom theme, replacing any sheet attached before. The editor's block
 * is its own sheet after the rest, so a picker drag rebuilds only that.
 */
export function attachCustomTheme(css: string) {
  const block = css.match(EDITOR_BLOCK)?.[0] ?? ''
  const roles = new Set(readEditorColors(css).keys())
  const rest = css.replace(EDITOR_BLOCK, '')
  const key = `${[...roles].join()}\n${rest}`
  if (base?.key !== key || !appUtilities?.length)
    base = { key, sheets: [scopedSheet(rest, roles), utilitySheet(roles)] }
  const sheets = [...base.sheets, scopedSheet(block, new Set())]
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

/** Any CSS colour as sRGB `#rrggbb` (alpha dropped), or null if it is invalid or transparent. */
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
  const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
  // A transparent colour reads back as black, which says nothing about how dark it looks.
  if (a === 0) return null
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}
