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

/** The `surface-*` utilities, numbered in dark-theme terms, mapped onto the picker colours. */
const SURFACE_RULES = (
  [
    ['bg', 'background-color', [950, 900], '--background'],
    ['bg', 'background-color', [850, 800], '--card'],
    ['bg', 'background-color', [700, 600], '--muted'],
    ['text', 'color', [50, 100, 200], '--foreground'],
    ['text', 'color', [300, 400, 500, 600], '--muted-foreground'],
    ['border', 'border-color', [500, 600, 700, 800], '--border'],
  ] as const
)
  .map(
    ([prefix, property, shades, color]) =>
      `${shades.map((n) => `${SCOPE} .${prefix}-surface-${n}`).join(',\n')} {\n  ${property}: var(${color});\n}`,
  )
  .join('\n')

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
      if (!/^(?::root|html)(?![\w-])|\.dark(?![\w-])/.test(first)) return `${SCOPE} ${sel}`
      const pseudo = first.indexOf('::')
      const at = pseudo === -1 ? first.length : pseudo
      return sel.slice(0, at) + SCOPE + sel.slice(at)
    })
    .join(', ')
}

const EDITOR_MARK = '/* Colours set in Aventura */'
const EDITOR_END = '/* End of colours set in Aventura */'
// The second form is a block from before the end marker: the mark and one rule.
const EDITOR_BLOCK =
  /\/\* Colours set in Aventura \*\/(?:[\s\S]*?\/\* End of colours set in Aventura \*\/|\s*[^{}]*\{[^}]*\})\n?/
const DECLARATION = /(--[\w-]+)\s*:\s*([^;}]+);/g

/** The colours set through the in-app editor, read from the block it adds to the sheet. */
export function readEditorColors(css: string): Map<CustomColorName, string> {
  const block = css.match(EDITOR_BLOCK)?.[0] ?? ''
  const colors = new Map<CustomColorName, string>()
  for (const [, name, value] of block.matchAll(DECLARATION)) {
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
  const block = `${EDITOR_MARK}\n:root${SCOPE} {\n${lines}\n}\n${SURFACE_RULES}\n${EDITOR_END}\n`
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

function scopeRules(rules: CSSStyleSheet | CSSGroupingRule) {
  for (let i = rules.cssRules.length - 1; i >= 0; i--) {
    const rule = rules.cssRules[i]
    if (rule instanceof CSSStyleRule) {
      rule.selectorText = scopeSelector(rule.selectorText)
      // An assignment the parser rejects is ignored, which would leave the rule unscoped.
      const scoped = splitSelectorList(rule.selectorText).every((s) => s.includes('data-theme'))
      if (!scoped) rules.deleteRule(i)
    } else if (rule instanceof CSSGroupingRule) {
      scopeRules(rule)
    } else if (!(rule instanceof CSSKeyframesRule || rule instanceof CSSFontFaceRule)) {
      rules.deleteRule(i)
    }
  }
}

let attached: CSSStyleSheet | null = null

/** Attach `css`, scoped to the Custom theme, replacing any sheet attached before. */
export function attachCustomTheme(css: string) {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  scopeRules(sheet)
  document.adoptedStyleSheets = [
    ...document.adoptedStyleSheets.filter((s) => s !== attached),
    sheet,
  ]
  attached = sheet
}

export function detachCustomTheme() {
  if (!attached) return
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== attached)
  attached = null
}

let canvas: CanvasRenderingContext2D | null = null

/** Any CSS colour as `#rrggbb` (alpha dropped), or null if the browser can't parse it. */
export function cssColorToHex(value: string): string | null {
  canvas ??= document.createElement('canvas').getContext('2d')
  if (!canvas || !value) return null
  canvas.fillStyle = '#010203'
  canvas.fillStyle = value
  const out = String(canvas.fillStyle)
  if (out.startsWith('#')) return out === '#010203' && value !== '#010203' ? null : out
  const rgb = out.match(/[\d.]+/g)
  if (!rgb || rgb.length < 3) return null
  return `#${rgb
    .slice(0, 3)
    .map((n) => Math.round(Number(n)).toString(16).padStart(2, '0'))
    .join('')}`
}
