import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { docsCheck, type Options } from './docs-check.ts'
import { AGENTS_BLOCK_MAX_ENTRIES } from './docs-check/constants.ts'
import { slugify } from './docs-check/markdown.ts'
import { problemText, type Problem } from './shared/report.ts'
import { commit, git, runScript, tempRepo, write } from './shared/test-repo.ts'

const TAGS = 'persistence: Database schema, storage, and migrations\ncache: Caching strategy\n'
// The repository's Markdown settings, without its plugins, which a temp repo can't resolve.
const PRETTIERRC = JSON.stringify({
  printWidth: 100,
  overrides: [{ files: ['docs/**/*.md', '**/AGENTS.md'], options: { proseWrap: 'always' } }],
})
const AGENTS =
  '# Agents\n\nHand-written.\n\n<!-- BEGIN GENERATED: decisions -->\n<!-- END GENERATED: decisions -->\n'
const BODY = `# Title

## Context and Problem Statement

Why.

## Considered Options

- A
- B

## Decision Outcome

Chosen option: "A", because reasons.

### Consequences

- Good, because x
- Bad, because y
`

function adr(frontmatter: string, body = BODY): string {
  return `---\n${frontmatter}\n---\n\n${body}`
}

/** A git repo holding a minimal valid system plus `files`; `null` leaves a default out. */
function repo(files: Record<string, string | null>): string {
  const root = tempRepo('docs-check-')
  const all: Record<string, string | null> = {
    'docs/decision-tags.yml': TAGS,
    'docs/ARCHITECTURE.md': '# Architecture\n',
    'docs/adr-template.md': '# Template\n',
    'AGENTS.md': AGENTS,
    '.prettierrc': PRETTIERRC,
    ...files,
  }
  for (const [file, content] of Object.entries(all)) {
    if (content !== null) write(root, file, content)
  }
  return root
}

const read = (root: string, file: string) => readFileSync(path.join(root, file), 'utf8')

/** docsCheck's result, with each problem as the text it prints, and whether it fails the run. */
async function validate(
  root: string,
  { strict = false, ...options }: Options & { strict?: boolean } = {},
) {
  const { findings, ...rest } = await docsCheck(root, options)
  const { errors, warnings, notices } = findings
  const text = (problems: Problem[]) => problems.map(problemText)
  return {
    ...rest,
    ok: !findings.failed(strict),
    errors: text(errors),
    warnings: text(warnings),
    notices: text(notices),
  }
}

/** Generates the outputs, then validates as the hook does. */
async function check(root: string, strict = false) {
  await docsCheck(root, { write: true })
  return await validate(root, { strict })
}

async function errorsFor(files: Record<string, string | null>): Promise<string[]> {
  return (await check(repo(files))).errors
}

describe('a valid set', () => {
  it('passes and renders the index grouped by tag, in vocabulary order, without untagged ADRs', async () => {
    const root = repo({
      'docs/decisions/2026-01-02-cache-keys.md': adr(
        'summary: Generate our own cache keys.\ntags: [cache, persistence]\ncross-cutting: true',
      ),
      'docs/decisions/sub/2026-01-01-wal-mode.md': adr(
        'summary: Run SQLite in WAL mode.\ntags: [persistence]',
      ),
      'docs/decisions/2026-01-03-plain-rule.md': adr('summary: Keep it plain.'),
    })
    const result = await check(root)
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)

    const readme = read(root, 'docs/README.md')
    const persistence = readme.indexOf('## persistence: Database schema')
    const cache = readme.indexOf('## cache: Caching strategy')
    expect(persistence).toBeGreaterThan(-1)
    expect(cache).toBeGreaterThan(persistence)
    const persistenceSection = readme.slice(persistence, cache)
    expect(persistenceSection.indexOf('wal-mode')).toBeLessThan(
      persistenceSection.indexOf('cache-keys'),
    )
    expect(readme.slice(cache)).toContain(
      '- Generate our own cache keys. [cache-keys](decisions/2026-01-02-cache-keys.md)',
    )
    expect(readme).not.toContain('## General')
    expect(readme).not.toContain('plain-rule')

    const agents = read(root, 'AGENTS.md')
    expect(agents).toContain('Hand-written.')
    expect(agents).toContain(
      '- Generate our own cache keys. [cache-keys](docs/decisions/2026-01-02-cache-keys.md)',
    )
    expect(agents).not.toContain('wal-mode')
  })

  it('writes byte-identical output on a second run', async () => {
    const root = repo({ 'docs/decisions/2026-01-01-a.md': adr('summary: A.\ncross-cutting: true') })
    await docsCheck(root, { write: true })
    const readme = read(root, 'docs/README.md')
    const agents = read(root, 'AGENTS.md')
    expect((await validate(root, { write: true })).written).toEqual([])
    expect(read(root, 'docs/README.md')).toBe(readme)
    expect(read(root, 'AGENTS.md')).toBe(agents)
    expect(readme).not.toContain('\r')
  })
})

describe('filenames and slugs', () => {
  it('rejects a name without a date or with an uppercase slug', async () => {
    expect(await errorsFor({ 'docs/decisions/cache.md': adr('summary: A.') })).toEqual([
      expect.stringContaining('name it YYYY-MM-DD-slug.md'),
    ])
    expect(await errorsFor({ 'docs/decisions/2026-01-01-Cache.md': adr('summary: A.') })).toEqual([
      expect.stringContaining('name it YYYY-MM-DD-slug.md'),
    ])
  })

  it('rejects a date that does not exist', async () => {
    expect(await errorsFor({ 'docs/decisions/2026-02-30-a.md': adr('summary: A.') })).toEqual([
      expect.stringContaining('2026-02-30 is not a real date'),
    ])
  })

  it('rejects a slug used twice, across subdirectories and dates', async () => {
    const errors = await errorsFor({
      'docs/decisions/2026-01-01-a.md': adr('summary: A.'),
      'docs/decisions/old/2025-01-01-a.md': adr('summary: Older A.'),
    })
    expect(errors).toEqual([expect.stringContaining('slug "a" is already used by')])
  })
})

describe('frontmatter', () => {
  const file = 'docs/decisions/2026-01-01-a.md'

  it.each([
    ['tags: [cache]', 'summary is required'],
    ['summary: "   "', 'summary is required'],
    [`summary: ${'x'.repeat(513)}`, 'summary is 513 characters, over the limit of 512'],
    ['summary: A.\nstatus: accepted', 'unknown frontmatter key "status"'],
    ['summary: A.\ntags: cache', 'tags must be a list of strings'],
    ['summary: A.\ntags: [nope]', 'tag "nope" is not in docs/decision-tags.yml'],
    ['summary: A.\ncross-cutting: yes please', 'cross-cutting must be true or false'],
    ['summary: A.\nactive: "true"', 'active must be true or false'],
    ['summary: A.\nsuperseded-by: 2026-01-02-b.md', 'superseded-by must be the slug'],
  ])('%j fails with "%s"', async (frontmatter, message) => {
    expect(await errorsFor({ [file]: adr(frontmatter) })).toEqual([
      expect.stringContaining(message),
    ])
  })

  it('requires frontmatter', async () => {
    expect(await errorsFor({ [file]: BODY })).toContain(
      `${file}: missing frontmatter; copy it from docs/adr-template.md`,
    )
  })

  it('accepts a summary of exactly the limit', async () => {
    expect(await errorsFor({ [file]: adr(`summary: ${'x'.repeat(512)}`) })).toEqual([])
  })

  it('notes a summary over two lines, without failing even under --strict', async () => {
    expect(
      (await check(repo({ [file]: adr(`summary: ${'x'.repeat(236)}`) }), true)).notices,
    ).toEqual([])
    const result = await check(
      repo({ [file]: adr(`summary: ${'x'.repeat(237)}\ntags: [cache]`) }),
      true,
    )
    expect(result).toMatchObject({ ok: true, errors: [], warnings: [] })
    expect(result.notices).toEqual([
      `${file}: summary is 237 characters, past two lines; aim for under 118`,
    ])
  })
})

describe('body', () => {
  const file = 'docs/decisions/2026-01-01-a.md'

  it('requires every MADR heading', async () => {
    const errors = await errorsFor({
      [file]: adr('summary: A.', BODY.replace('## Considered Options', '## Options')),
    })
    expect(errors).toEqual([expect.stringContaining('missing the "Considered Options" heading')])
  })

  it('requires an accepted downside under Consequences', async () => {
    const errors = await errorsFor({
      [file]: adr('summary: A.', BODY.replace('- Bad, because y', '- Neutral')),
    })
    expect(errors).toEqual([expect.stringContaining('Consequences needs a "- Bad, because')])
  })

  it('does not count a Bad line from a later section', async () => {
    const body = `${BODY.replace('- Bad, because y', '')}\n## More Information\n\n- Bad, because z\n`
    expect(await errorsFor({ [file]: adr('summary: A.', body) })).toEqual([
      expect.stringContaining('Consequences needs'),
    ])
  })
})

describe('an ADR with every problem', () => {
  it('reports them in filename, frontmatter, then body order', async () => {
    const file = 'docs/decisions/2026-02-30-a.md'
    const frontmatter = [
      'summary: ""',
      'status: accepted',
      'tags: [nope]',
      'scope: [../x]',
      'cross-cutting: maybe',
      'superseded-by: Not A Slug',
      'active: maybe',
    ].join('\n')
    const body = BODY.replace(/## Decision Outcome\n\n.*\n/, '').replace('- Bad, because y', '')
    expect(await errorsFor({ [file]: adr(frontmatter, body) })).toEqual(
      [
        '2026-02-30 is not a real date; fix the filename',
        'unknown frontmatter key "status"; allowed: summary, tags, scope, cross-cutting, active, superseded-by',
        'summary is required: the ruling in one or two imperative sentences',
        'tag "nope" is not in docs/decision-tags.yml; use a listed tag or add it there',
        'scope "../x" must be a repository-relative directory, without globs or ".."',
        'cross-cutting must be true or false',
        'superseded-by must be the slug of another ADR, without its date',
        'active must be true or false',
        'missing the "Decision Outcome" heading; see docs/adr-template.md',
        'Consequences needs a "- Bad, because …" item naming the accepted downside',
      ].map((message) => `${file}: ${message}`),
    )
  })
})

describe('deprecation and supersession', () => {
  it('lists a deprecated ADR with its successor and keeps it out of AGENTS.md', async () => {
    const root = repo({
      'docs/decisions/2026-01-01-old.md': adr(
        'summary: Old way.\ntags: [cache]\nactive: true\nsuperseded-by: new\ncross-cutting: true',
      ),
      'docs/decisions/2026-02-01-new.md': adr('summary: New way.\ncross-cutting: true'),
    })
    expect((await check(root)).errors).toEqual([])
    expect(read(root, 'docs/README.md')).toContain(
      '- **Deprecated → [new](decisions/2026-02-01-new.md).** Old way. [old](decisions/2026-01-01-old.md)',
    )
    expect(read(root, 'AGENTS.md')).not.toContain('Old way.')
  })

  it('rejects a deprecated ADR whose successor is not active', async () => {
    const errors = await errorsFor({
      'docs/decisions/2026-01-01-a.md': adr('summary: A.\nactive: true\nsuperseded-by: b'),
      'docs/decisions/2026-02-01-b.md': adr('summary: B.\nsuperseded-by: c'),
      'docs/decisions/2026-03-01-c.md': adr('summary: C.'),
    })
    expect(errors).toEqual([expect.stringContaining('its successor b is superseded')])
  })

  it('follows a supersession chain to a retired terminal and lists none of it', async () => {
    const root = repo({
      'docs/decisions/2026-01-01-a.md': adr('summary: A.\nsuperseded-by: b'),
      'docs/decisions/2026-02-01-b.md': adr('summary: B.\nsuperseded-by: c'),
      'docs/decisions/2026-03-01-c.md': adr('summary: C.\nactive: false'),
    })
    expect((await check(root)).errors).toEqual([])
    expect(read(root, 'docs/README.md')).toContain('No tagged decisions yet.')
  })

  it('defaults active to false when superseded-by is set', async () => {
    const root = repo({
      'docs/decisions/2026-01-01-a.md': adr('summary: A.\nsuperseded-by: b'),
      'docs/decisions/2026-02-01-b.md': adr('summary: B.'),
    })
    await check(root)
    expect(read(root, 'docs/README.md')).not.toContain('[a]')
  })

  it('rejects a successor that does not exist', async () => {
    expect(
      await errorsFor({
        'docs/decisions/2026-01-01-a.md': adr('summary: A.\nsuperseded-by: gone'),
      }),
    ).toEqual([expect.stringContaining('superseded-by names "gone", which no ADR has')])
  })

  it('rejects a cycle', async () => {
    const errors = await errorsFor({
      'docs/decisions/2026-01-01-a.md': adr('summary: A.\nsuperseded-by: b'),
      'docs/decisions/2026-02-01-b.md': adr('summary: B.\nsuperseded-by: a'),
    })
    expect(errors).toContain(
      'docs/decisions/2026-01-01-a.md: superseded-by loops (a → b → a); break the cycle',
    )
  })
})

describe('code anchors', () => {
  const decisions = {
    'docs/decisions/2026-01-01-live.md': adr('summary: Live.'),
    'docs/decisions/2026-01-02-fading.md': adr(
      'summary: Fading.\nactive: true\nsuperseded-by: live',
    ),
    'docs/decisions/2026-01-03-gone.md': adr('summary: Gone.\nsuperseded-by: live'),
    'docs/decisions/2026-01-04-dropped.md': adr('summary: Dropped.\nactive: false'),
  }

  it('accepts anchors to active and deprecated ADRs', async () => {
    const source = '// ADR(live): why\n/* ADR(fading) */\nLOADR(nothing)\n'
    expect(await errorsFor({ ...decisions, 'src/a.ts': source })).toEqual([])
  })

  it('rejects anchors to superseded, retired and missing ADRs, with the line', async () => {
    const source = '// ADR(gone)\n# ADR(dropped)\n<!-- ADR(nothing) -->\n'
    expect(await errorsFor({ ...decisions, 'src/a.svelte': source })).toEqual([
      'src/a.svelte:1: ADR(gone) names a superseded ADR; bring the code in line with live and update the anchor',
      'src/a.svelte:2: ADR(dropped) names a retired ADR; remove the anchor',
      'src/a.svelte:3: ADR(nothing) names no ADR; fix the slug or write the ADR',
    ])
  })

  it('ignores Markdown, docs/, binaries and ignored files', async () => {
    expect(
      await errorsFor({
        'notes.md': 'Write `ADR(slug)` in a comment.\n',
        'docs/evidence/x.ts': '// ADR(nothing)\n',
        'docs/decisions/2026-01-01-a.md': adr('summary: A.\n', `${BODY}\n[x](../evidence/x.ts)\n`),
        'bin.dat': 'ADR(nothing)\0',
        '.gitignore': 'ignored.ts\n',
        'ignored.ts': '// ADR(nothing)\n',
      }),
    ).toEqual([])
  })
})

describe('listing', () => {
  it('skips an untracked nested repository, which git lists as a directory', async () => {
    const root = repo({ 'sub/a.ts': '// ADR(nothing)\n' })
    git(path.join(root, 'sub'), 'init', '-q')
    expect((await check(root)).errors).toEqual([])
  })
})

describe('doc paths in source', () => {
  it('rejects a doc path that does not exist, or a fragment it lacks', async () => {
    const errors = await errorsFor({
      'docs/guide.md': '# Guide\n\n## Caching\n',
      'docs/decisions/2026-01-01-a.md': adr('summary: A.', `${BODY}\n[g](../guide.md)\n`),
      'src/a.ts': [
        '// See docs/guide.md and docs/guide.md#caching.',
        '// See docs/gone.md.',
        '// See docs/guide.md#nope',
        "const url = 'https://example.com/docs/elsewhere.md'",
      ].join('\n'),
    })
    expect(errors).toEqual([
      'src/a.ts:2: docs/gone.md does not exist; point it at the current doc or ADR',
      'src/a.ts:3: docs/guide.md#nope: docs/guide.md has no heading or anchor "#nope"; point it at the current doc or ADR',
    ])
  })
})

describe('links', () => {
  it('checks paths and fragments in every Markdown file, skipping code and URLs', async () => {
    const errors = await errorsFor({
      'README.md': '[ok](docs/ARCHITECTURE.md#architecture) [bad](docs/missing.md)\n',
      'docs/ARCHITECTURE.md': [
        '# Architecture',
        '',
        '## The `#lib` import',
        '',
        '[self](#the-lib-import) [dir](../docs/) [up](../README.md) [web](https://x.y/z.md)',
        '[frag](#no-such) `[code](nope.md)`',
        '',
        '```',
        '[fenced](nope.md)',
        '```',
      ].join('\n'),
    })
    expect(errors).toEqual([
      'README.md: docs/missing.md does not exist',
      'docs/ARCHITECTURE.md: #no-such: docs/ARCHITECTURE.md has no heading or anchor "#no-such"',
    ])
  })

  it('numbers repeated headings as GitHub does', async () => {
    const errors = await errorsFor({
      'docs/ARCHITECTURE.md': '# A\n\n## A-1\n\n## A\n\n[x](#a-1) [y](#a-2)\n',
    })
    expect(errors).toEqual([])
  })

  it('decodes named entities in a heading, but not in its code', async () => {
    const errors = await errorsFor({
      'docs/ARCHITECTURE.md':
        '# A &amp; B\n\n## `c&amp;d`\n\n[x](#a--b) [y](#campd) [z](#a-amp-b)\n',
    })
    expect(errors).toEqual([
      'docs/ARCHITECTURE.md: #a-amp-b: docs/ARCHITECTURE.md has no heading or anchor "#a-amp-b"',
    ])
  })

  it('counts an HTML anchor, but not one shown as code', async () => {
    const errors = await errorsFor({
      'docs/ARCHITECTURE.md': [
        '# Architecture',
        '',
        'Real <a id="real"></a>, shown `<a id="inline"></a>`.',
        '',
        '```',
        '<a id="fenced"></a>',
        '```',
        '',
        '[a](#real) [b](#inline) [c](#fenced)',
      ].join('\n'),
    })
    expect(errors).toEqual([
      'docs/ARCHITECTURE.md: #inline: docs/ARCHITECTURE.md has no heading or anchor "#inline"',
      'docs/ARCHITECTURE.md: #fenced: docs/ARCHITECTURE.md has no heading or anchor "#fenced"',
    ])
  })

  it('encodes a directory name that a link would misread', async () => {
    const root = repo({ 'docs/decisions/c#1/2026-01-01-a.md': adr('summary: A.\ntags: [cache]') })
    expect(await check(root, true)).toMatchObject({ ok: true, errors: [] })
    expect(read(root, 'docs/README.md')).toContain('(decisions/c%231/2026-01-01-a.md)')
  })

  it('encodes an unbalanced parenthesis in a directory name', async () => {
    const root = repo({ 'docs/decisions/c(1/2026-01-01-a.md': adr('summary: A.\ntags: [cache]') })
    expect(await check(root, true)).toMatchObject({ ok: true, errors: [] })
    expect(read(root, 'docs/README.md')).toContain('(decisions/c%281/2026-01-01-a.md)')
  })

  it('rejects a link out of the repository', async () => {
    expect(await errorsFor({ 'docs/ARCHITECTURE.md': '[x](../../elsewhere.md)\n' })).toEqual([
      'docs/ARCHITECTURE.md: ../../elsewhere.md points outside the repository',
    ])
  })
})

describe('evidence', () => {
  it('warns about an orphan, which fails only under --strict', async () => {
    const root = repo({ 'docs/evidence/run.log': 'data\n' })
    const result = await check(root)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([
      expect.stringContaining('docs/evidence/run.log: no ADR links'),
    ])
    expect(result.ok).toBe(true)
    expect((await check(root, true)).ok).toBe(false)
  })

  it('counts a link from an ADR in any state, and a folder link for everything under it', async () => {
    const root = repo({
      'docs/decisions/2026-01-01-a.md': adr(
        'summary: A.\nactive: false',
        `${BODY}\n[run](../evidence/run.log) [study](../evidence/study/)\n`,
      ),
      'docs/evidence/run.log': 'data\n',
      'docs/evidence/study/notes.md': '# Notes\n',
      'docs/evidence/study/deep/data.csv': 'a,b\n',
    })
    expect(await check(root, true)).toMatchObject({ ok: true, errors: [], warnings: [] })
  })

  it('does not count a link from outside the decisions', async () => {
    const root = repo({
      'docs/ARCHITECTURE.md': '[run](evidence/run.log)\n',
      'docs/evidence/run.log': 'data\n',
    })
    expect((await check(root)).warnings).toHaveLength(1)
  })

  it('does not count a link to docs/evidence/ itself, or to anything above it', async () => {
    const root = repo({
      'docs/decisions/2026-01-01-a.md': adr(
        'summary: A.\ntags: [cache]',
        `${BODY}\n[all](../evidence/) [docs](../) [root](../../)\n`,
      ),
      'docs/evidence/run.log': 'data\n',
      'docs/evidence/study/data.csv': 'a,b\n',
    })
    expect((await check(root)).warnings).toEqual([
      expect.stringContaining('docs/evidence/run.log: no ADR links'),
      expect.stringContaining('docs/evidence/study/data.csv: no ADR links'),
    ])
  })
})

describe('reachability', () => {
  const file = (slug: string) => `docs/decisions/2026-01-01-${slug}.md`
  const bare = file('a')
  const anchorA = '// ADR(a): kept\n'

  it('warns about an untagged, unanchored active ADR, and fails only under --strict', async () => {
    const root = repo({ [bare]: adr('summary: A.') })
    const warning = `${bare}: no tag, no scope and no ADR(a) anchor, so nothing leads here; tag it, scope it to the directory it governs, or anchor it in the code`
    expect((await check(root)).warnings).toEqual([warning])
    expect((await check(root)).ok).toBe(true)
    expect(await check(root, true)).toMatchObject({ ok: false, errors: [], warnings: [warning] })
  })

  it.each([
    ['tagged', { [bare]: adr('summary: A.\ntags: [cache]') }],
    ['anchored from source', { [bare]: adr('summary: A.'), 'src/a.ts': anchorA }],
    ['scoped', { [bare]: adr('summary: A.\nscope: [src]'), 'src/a.ts': '' }],
    ['cross-cutting', { [bare]: adr('summary: A.\ncross-cutting: true') }],
    ['retired', { [bare]: adr('summary: A.\nactive: false') }],
  ])('does not warn about an ADR that is %s', async (_, files) => {
    expect(await check(repo(files), true)).toMatchObject({ ok: true, errors: [], warnings: [] })
  })

  it('does not count an anchor in a Markdown file or under docs/', async () => {
    const root = repo({
      [bare]: adr('summary: A.'),
      'README.md': anchorA,
      'docs/notes.txt': anchorA,
    })
    expect((await check(root)).warnings).toHaveLength(1)
  })

  const many = (count: number, extra = '') => {
    const files: Record<string, string> = { 'src/anchors.ts': '' }
    for (let i = 0; i < count; i++) {
      const slug = `d${i}`
      files[file(slug)] = adr(`summary: D${i}.${extra}`)
      files['src/anchors.ts'] += `// ADR(${slug}): kept\n`
    }
    return files
  }

  it('notes a tag section over the limit, not at it', async () => {
    expect((await check(repo(many(20, '\ntags: [cache]')), true)).notices).toEqual([])
    const result = await check(repo(many(21, '\ntags: [cache]')), true)
    expect(result).toMatchObject({ ok: true, errors: [], warnings: [] })
    expect(result.notices).toEqual([
      'docs/README.md: cache lists 21 decisions, over 20; split it in docs/decision-tags.yml',
    ])
  })

  it('neither lists nor counts untagged ADRs, however many', async () => {
    const root = repo(many(40))
    expect(await check(root, true)).toMatchObject({
      ok: true,
      errors: [],
      warnings: [],
      notices: [],
    })
    expect(read(root, 'docs/README.md')).not.toContain('[d0]')
  })

  describe('deprecated', () => {
    const successor = { [file('b')]: adr('summary: B.\ntags: [cache]') }
    const deprecated = (frontmatter = '') => ({
      ...successor,
      [bare]: adr(`summary: A.${frontmatter}\nactive: true\nsuperseded-by: b`),
    })
    const notice = `${bare}: deprecated, and no code anchors it any more; if nothing still follows it, set active: false`

    it('notes an untagged one no code anchors, without a warning', async () => {
      const result = await check(repo(deprecated()), true)
      expect(result).toMatchObject({ ok: true, errors: [], warnings: [] })
      expect(result.notices).toEqual([notice])
    })

    it('drops the notice once an anchor exists', async () => {
      const result = await check(repo({ ...deprecated(), 'src/a.ts': anchorA }), true)
      expect(result).toMatchObject({ ok: true, errors: [], warnings: [], notices: [] })
    })

    it('does not note a tagged one', async () => {
      const result = await check(repo(deprecated('\ntags: [cache]')), true)
      expect(result).toMatchObject({ ok: true, errors: [], warnings: [], notices: [] })
    })
  })
})

describe('scope', () => {
  const file = 'docs/decisions/2026-01-01-a.md'
  const nested = 'src/x/AGENTS.md'
  const source = { 'src/x/a.ts': '', 'src/x/deep/b.ts': '' }
  const scoped = (summary = 'A.') => adr(`summary: ${summary}\nscope: [src/x/]`)
  const unscoped = adr('summary: A.\ntags: [cache]')
  const line = '- A. [a](../../docs/decisions/2026-01-01-a.md)'

  it('generates AGENTS.md in the scoped directory and leaves the ADR out of the index', async () => {
    const root = repo({ [file]: scoped(), ...source })
    expect(await check(root, true)).toMatchObject({ ok: true, errors: [], warnings: [] })
    const generated = read(root, nested)
    expect(generated.startsWith('# `src/x`\n\n<!-- BEGIN GENERATED: decisions -->\n')).toBe(true)
    expect(generated).toContain(`\n${line}\n`)
    expect(read(root, 'docs/README.md')).not.toContain('[a]')
  })

  it('appends to a hand-written AGENTS.md and keeps its text when regenerating', async () => {
    const notes = '# Notes\n\nKeep this.\n'
    const root = repo({ [file]: scoped(), ...source, [nested]: notes })
    expect((await check(root)).errors).toEqual([])
    expect(read(root, nested).startsWith(`${notes}\n<!-- BEGIN GENERATED: decisions -->`)).toBe(
      true,
    )
    writeFileSync(path.join(root, file), scoped('B.'))
    expect((await check(root)).errors).toEqual([])
    expect(read(root, nested)).toContain('Keep this.')
    expect(read(root, nested)).toContain('- B. [a]')
    expect(read(root, nested)).not.toContain('- A.')
  })

  it('rejects a hand-edited block', async () => {
    const root = repo({ [file]: scoped(), ...source })
    await docsCheck(root, { write: true })
    writeFileSync(path.join(root, nested), read(root, nested).replace('- A.', '- Z.'))
    expect((await validate(root)).errors).toEqual([
      `${nested}: stale or was edited by hand; run \`npm run docs:gen\` and commit the result`,
    ])
  })

  it.each([
    ['scope: [src/missing]', 'scope src/missing is not a directory in the repository'],
    ['scope: [src/x/a.ts]', 'scope src/x/a.ts is not a directory in the repository'],
    ['scope: ["src/*"]', 'must be a repository-relative directory'],
    ['scope: [../x]', 'must be a repository-relative directory'],
    ['scope: [/src/x]', 'must be a repository-relative directory'],
    ['scope: [.]', 'is the repository root'],
    ['scope: src/x', 'scope must be a list of directories'],
  ])('%j fails with "%s"', async (frontmatter, message) => {
    const errors = await errorsFor({
      [file]: adr(`summary: A.\ntags: [cache]\n${frontmatter}`),
      ...source,
    })
    expect(errors).toEqual([expect.stringContaining(message)])
  })

  it('does not generate a block for a retired ADR', async () => {
    const root = repo({ [file]: adr('summary: A.\nscope: [src/x]\nactive: false'), ...source })
    expect((await check(root)).errors).toEqual([])
    expect(existsSync(path.join(root, nested))).toBe(false)
  })

  it('deletes a file it generated once nothing scopes the directory', async () => {
    const root = repo({ [file]: scoped(), ...source })
    await check(root)
    writeFileSync(path.join(root, file), unscoped)
    expect((await validate(root)).errors).toContain(
      `${nested}: holds only a generated block that no ADR scopes any more; run \`npm run docs:gen\` and commit the result`,
    )
    expect((await validate(root, { write: true })).removed).toEqual([nested])
    expect(existsSync(path.join(root, nested))).toBe(false)
    expect((await validate(root)).errors).toEqual([])
  })

  it('keeps hand-written text and drops only the block once nothing scopes the directory', async () => {
    const notes = '# Notes\n\nKeep this.\n'
    const root = repo({ [file]: scoped(), ...source, [nested]: notes })
    await check(root)
    writeFileSync(path.join(root, file), unscoped)
    expect((await check(root)).errors).toEqual([])
    expect(read(root, nested)).toBe(notes)
  })

  it('keeps the indentation of the text after a removed block', async () => {
    const notes = '# Notes\n'
    const code = '\n    indented code\n'
    const root = repo({ [file]: scoped(), ...source, [nested]: notes })
    await check(root)
    writeFileSync(path.join(root, nested), `${read(root, nested)}${code}`)
    writeFileSync(path.join(root, file), unscoped)
    expect((await check(root)).errors).toEqual([])
    expect(read(root, nested)).toBe(`${notes}${code}`)
  })

  it('removes no block while an ADR fails to parse', async () => {
    const root = repo({ [file]: scoped(), ...source })
    await check(root)
    writeFileSync(path.join(root, file), adr('summary: [A.\nscope: [src/x]'))
    const result = await validate(root, { write: true })
    expect(result.errors).toContainEqual(expect.stringContaining('frontmatter is not valid YAML'))
    expect(result.removed).toEqual([])
    expect(existsSync(path.join(root, nested))).toBe(true)
  })

  it('writes nothing while an ADR sharing the scope fails to parse', async () => {
    const other = 'docs/decisions/2026-01-02-b.md'
    const root = repo({
      [file]: scoped(),
      [other]: adr('summary: B.\ntags: [cache]\nscope: [src/x]'),
      ...source,
    })
    expect((await check(root)).errors).toEqual([])
    const before = [read(root, nested), read(root, 'docs/README.md')]
    expect(before[0]).toContain('- B. [b]')
    writeFileSync(path.join(root, other), adr('summary: [B.\ntags: [cache]\nscope: [src/x]'))
    const result = await validate(root, { write: true })
    expect(result.errors).toContainEqual(expect.stringContaining('frontmatter is not valid YAML'))
    expect(result.written).toEqual([])
    expect([read(root, nested), read(root, 'docs/README.md')]).toEqual(before)
  })

  it('finds an orphaned block in a directory no ADR scopes', async () => {
    const orphan = 'src/y/AGENTS.md'
    const root = repo({
      [orphan]:
        '# Y\n\n<!-- BEGIN GENERATED: decisions -->\n- Stale.\n<!-- END GENERATED: decisions -->\n',
    })
    expect((await validate(root)).errors).toContain(
      `${orphan}: stale or was edited by hand; run \`npm run docs:gen\` and commit the result`,
    )
    await docsCheck(root, { write: true })
    expect(read(root, orphan)).toBe('# Y\n')
  })
})

/** A repo whose HEAD holds `files`, then the working tree after `change`. */
async function against(
  files: Record<string, string>,
  change: (root: string) => void,
  base = 'HEAD',
) {
  const root = repo(files)
  await docsCheck(root, { write: true })
  commit(root)
  change(root)
  await docsCheck(root, { write: true })
  return validate(root, { base })
}

describe('merged summaries', () => {
  const file = 'docs/decisions/2026-01-01-a.md'
  const merged = adr('summary: Keep the ruling.\ntags: [cache]')

  it.each([
    ['unchanged', () => {}],
    [
      'reflowed',
      (root: string) => write(root, file, adr('summary: >\n  Keep the\n  ruling.\ntags: [cache]')),
    ],
    [
      'retagged',
      (root: string) => write(root, file, adr('summary: Keep the ruling.\ncross-cutting: true')),
    ],
    ['body edited', (root: string) => write(root, file, merged.replace('Why.', 'Why, refined.'))],
    [
      'moved into a subdirectory with a new date',
      (root: string) => {
        rmSync(path.join(root, file))
        write(root, 'docs/decisions/old/2026-02-01-a.md', merged)
      },
    ],
  ])('accepts a merged ADR that is %s', async (_, change) => {
    expect(await against({ [file]: merged }, change)).toMatchObject({ errors: [], notices: [] })
  })

  it('rejects a changed summary', async () => {
    const result = await against({ [file]: merged }, (root) =>
      write(root, file, adr('summary: A new ruling.\ntags: [cache]')),
    )
    expect(result.errors).toEqual([
      `${file}: the summary of a merged ADR is its ruling and must stay "Keep the ruling."; restore it, and supersede the ADR to change the ruling`,
    ])
  })

  it('rejects a removed ADR', async () => {
    const result = await against({ [file]: merged }, (root) => rmSync(path.join(root, file)))
    expect(result.errors).toEqual([
      `${file}: merged ADR a was removed or renamed; restore it, and retire it with active: false instead`,
    ])
  })

  it('does not hold merged ADRs to the current tags or headings', async () => {
    const old = adr(
      'summary: Keep the ruling.\ntags: [cache]',
      BODY.replace('## Considered ', '## '),
    )
    const result = await against({ [file]: old }, (root) => {
      write(root, 'docs/decision-tags.yml', 'persistence: Storage\n')
      write(root, file, adr('summary: Keep the ruling.'))
      write(root, 'src/a.ts', '// ADR(a): kept\n')
    })
    expect(result).toMatchObject({ errors: [], warnings: [], notices: [] })
  })

  describe('a base it cannot resolve', () => {
    const missing =
      'no merge-base with nope, so merged summaries and new migrations were not checked; fetch nope'
    const committed = async () => {
      const root = repo({ [file]: merged })
      await docsCheck(root, { write: true })
      commit(root)
      return root
    }

    it('warns, which fails only under --strict', async () => {
      const root = await committed()
      expect(await validate(root, { base: 'nope' })).toMatchObject({
        ok: true,
        errors: [],
        warnings: [missing],
        notices: [],
      })
      expect((await validate(root, { base: 'nope', strict: true })).ok).toBe(false)
    })

    it('fails when the base is required', async () => {
      expect(await validate(await committed(), { base: 'nope', requireBase: true })).toMatchObject({
        ok: false,
        errors: [missing],
        warnings: [],
      })
    })
  })

  it('skips the check without a base', async () => {
    const root = repo({ [file]: merged })
    await docsCheck(root, { write: true })
    commit(root)
    rmSync(path.join(root, file))
    await docsCheck(root, { write: true })
    expect(await validate(root)).toMatchObject({ errors: [], notices: [] })
  })
})

describe('new migrations', () => {
  const decisions = {
    'docs/guide.md': '# Guide\n',
    'docs/decisions/2026-01-01-live.md': adr(
      'summary: Live.\ntags: [cache]',
      `${BODY}\n[g](../guide.md)\n`,
    ),
    'docs/decisions/2026-01-02-dropped.md': adr('summary: Dropped.\nactive: false'),
  }
  const migration = 'src-tauri/migrations/002_b.sql'
  const banned = (line: number, ref: string, base = 'HEAD') =>
    `${migration}:${line}: ${ref}: a migration can't change once it's in master, so it can't name an ADR or a doc that may move; explain it in a short comment and link to the migration from the ADR (if this migration is already in master, fetch ${base})`

  it('rejects any anchor or doc path in a migration the branch adds, even one that resolves', async () => {
    const result = await against(decisions, (root) =>
      write(root, migration, '-- See docs/guide.md.\n-- ADR(live)\nCREATE TABLE b (id);\n'),
    )
    expect(result.errors).toEqual([banned(1, 'docs/guide.md'), banned(2, 'ADR(live)')])
  })

  it('rejects a doc path that is not Markdown', async () => {
    const result = await against(decisions, (root) =>
      write(root, migration, '-- See docs/decision-tags.yml.\n'),
    )
    expect(result.errors).toEqual([banned(1, 'docs/decision-tags.yml')])
  })

  it('checks a migration committed on the branch', async () => {
    const root = repo(decisions)
    await docsCheck(root, { write: true })
    commit(root)
    write(root, migration, '-- See docs/guide.md.\n')
    commit(root)
    expect((await validate(root, { base: 'HEAD~1' })).errors).toEqual([
      banned(1, 'docs/guide.md', 'HEAD~1'),
    ])
  })

  it('skips a migration already at the merge-base, whatever it names', async () => {
    const result = await against(
      { ...decisions, [migration]: '-- See docs/gone.md.\n-- ADR(dropped)\n' },
      () => {},
    )
    expect(result).toMatchObject({ errors: [], warnings: [] })
  })

  it('leaves other SQL files to the usual checks', async () => {
    const result = await against(decisions, (root) =>
      write(root, 'src/q.sql', '-- See docs/guide.md.\n'),
    )
    expect(result.errors).toEqual([])
  })
})

describe('generated outputs', () => {
  it('rejects a hand-edited index or block', async () => {
    const root = repo({ 'docs/decisions/2026-01-01-a.md': adr('summary: A.\ncross-cutting: true') })
    await docsCheck(root, { write: true })
    writeFileSync(path.join(root, 'docs/README.md'), `${read(root, 'docs/README.md')}extra\n`)
    writeFileSync(path.join(root, 'AGENTS.md'), read(root, 'AGENTS.md').replace('- A.', '- B.'))
    expect((await validate(root)).errors).toEqual([
      'docs/README.md: stale or was edited by hand; run `npm run docs:gen` and commit the result',
      'AGENTS.md: stale or was edited by hand; run `npm run docs:gen` and commit the result',
    ])
  })

  it('reports a missing index in check mode', async () => {
    expect((await validate(repo({}))).errors).toContain(
      'docs/README.md: stale or was edited by hand; run `npm run docs:gen` and commit the result',
    )
  })

  it.each([
    ['missing', '# Agents\n'],
    ['duplicated', `${AGENTS}${AGENTS}`],
    ['reversed', '<!-- END GENERATED: decisions -->\n<!-- BEGIN GENERATED: decisions -->\n'],
  ])('rejects %s markers', async (_, agents) => {
    expect(await errorsFor({ 'AGENTS.md': agents })).toEqual([
      expect.stringContaining(
        'AGENTS.md: needs exactly one <!-- BEGIN GENERATED: decisions --> line',
      ),
    ])
  })

  it('rejects a missing AGENTS.md', async () => {
    expect(await errorsFor({ 'AGENTS.md': null })).toEqual([
      expect.stringContaining('AGENTS.md: missing'),
    ])
  })

  it('rejects a block over the entry budget', async () => {
    const files: Record<string, string> = {}
    for (let i = 0; i <= AGENTS_BLOCK_MAX_ENTRIES; i++) {
      files[`docs/decisions/2026-01-01-rule-${i}.md`] = adr(
        `summary: Rule ${i}.\ncross-cutting: true`,
      )
    }
    expect(await errorsFor(files)).toEqual([
      expect.stringContaining(`over the budget of ${AGENTS_BLOCK_MAX_ENTRIES}`),
    ])
  })
})

describe('formatting', () => {
  const file = 'docs/decisions/2026-01-01-a.md'
  const unformatted = adr('summary: A.\ntags: [cache]', BODY.replaceAll('\n- ', '\n* '))

  it('fails an unformatted ADR, and docs:gen formats it', async () => {
    const root = repo({ [file]: adr('summary: A.\ntags: [cache]') })
    await check(root)
    write(root, file, unformatted)
    expect((await validate(root)).errors).toEqual([
      `${file}: not formatted; run \`npm run docs:gen\` and commit the result`,
    ])
    expect((await validate(root, { write: true })).written).toEqual([file])
    expect(read(root, file)).toBe(adr('summary: A.\ntags: [cache]'))
    expect((await validate(root)).errors).toEqual([])
  })

  it('formats other docs without holding them to it', async () => {
    const area = 'docs/architecture/x.md'
    const root = repo({ [area]: '# X\n\n* one\n* two\n' })
    expect((await validate(root)).errors).not.toContainEqual(expect.stringContaining(area))
    await check(root)
    expect(read(root, area)).toBe('# X\n\n- one\n- two\n')
  })

  it('wraps prose in docs/ and folds a long summary to the same ruling', async () => {
    const summary = `Keep ${'the ruling '.repeat(12).trim()}.`
    const root = repo({ [file]: adr(`summary: ${summary}\ntags: [cache]`) })
    expect((await check(root)).errors).toEqual([])
    expect(read(root, file)).toMatch(/^---\nsummary:\n {2}Keep the ruling/)
    const readme = read(root, 'docs/README.md')
    expect(readme).toContain('- Keep the ruling')
    expect(readme.split('\n').filter((l) => l.length > 100)).toEqual([])
  })

  it('wraps long AGENTS.md entries and keeps them stable', async () => {
    const summary = `Keep ${'the ruling '.repeat(12).trim()}.`
    const root = repo({ [file]: adr(`summary: ${summary}\ncross-cutting: true`) })
    expect((await check(root)).errors).toEqual([])
    const agents = read(root, 'AGENTS.md')
    expect(agents).toContain('- Keep the ruling')
    expect(agents.split('\n').filter((l) => l.length > 100)).toEqual([])
    expect((await validate(root)).errors).toEqual([])
  })

  it('fails hand-written AGENTS.md text that is not formatted', async () => {
    const root = repo({ [file]: adr('summary: A.\ncross-cutting: true') })
    await check(root)
    write(root, 'AGENTS.md', read(root, 'AGENTS.md').replace('Hand-written.', '* Hand-written.'))
    expect((await validate(root)).errors).toEqual([
      `AGENTS.md: stale or was edited by hand; run \`npm run docs:gen\` and commit the result`,
    ])
    await check(root)
    expect(read(root, 'AGENTS.md')).toContain('- Hand-written.')
  })

  it('leaves Markdown outside docs/ alone', async () => {
    const guide = 'guides/x.md'
    const root = repo({ [guide]: '# X\n\n* one\n' })
    await check(root)
    expect(read(root, guide)).toBe('# X\n\n* one\n')
  })
})

describe('command line', () => {
  const run = (...args: string[]) =>
    runScript(path.join(import.meta.dirname, 'docs-check.ts'), args)

  it.each([
    [['--base', '--strict']],
    [['--strict', '--base']],
    [['--base=']],
    [['--base', '--strict', '--base', 'HEAD']],
    [['--bogus']],
    [['extra']],
  ])('rejects %j', (args) => {
    const result = run(...args)
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: docs-check')
  })
})

describe('slugify', () => {
  it('matches GitHub heading anchors', () => {
    expect(slugify('Importing `src/lib`')).toBe('importing-srclib')
    expect(slugify('The a<b & x bold')).toBe('the-ab--x-bold')
    expect(slugify('What the helpers do not do (yet)')).toBe('what-the-helpers-do-not-do-yet')
    expect(slugify('snake_case stays')).toBe('snake_case-stays')
  })
})
