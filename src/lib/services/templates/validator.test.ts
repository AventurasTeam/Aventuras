import { describe, it, expect } from 'vitest'
import { validateTemplate } from './validator'

const unknown = (template: string) =>
  validateTemplate(template)
    .errors.filter((e) => e.type === 'unknown_variable')
    .map((e) => e.message)

describe('validateTemplate', () => {
  it('accepts a loop over the style patterns', () => {
    expect(
      unknown(
        '{% if stylePatterns.size > 0 %}{% for p in stylePatterns %}{{ p.phrase }}{% endfor %}{% endif %}',
      ),
    ).toEqual([])
  })

  it('does not report a name the template assigns', () => {
    expect(unknown("{% assign povWord = 'first' %}{{ povWord }}")).toEqual([])
  })

  it('does not report a commented-out name', () => {
    expect(unknown('{% comment %}{{ oldVariable }}{% endcomment %}')).toEqual([])
  })

  it('reports a typo in a whitespace-controlled tag', () => {
    expect(unknown('{{- protagonistNmae }}')).toEqual([
      "Variable 'protagonistNmae' doesn't exist. Did you mean 'protagonistName'?",
    ])
  })

  it('reports only the syntax error for a template that does not parse', () => {
    const { valid, errors } = validateTemplate('{% if %}{{ nope }}')
    expect(valid).toBe(false)
    expect(errors.map((e) => e.type)).toEqual(['syntax'])
  })
})
