import { describe, it, expect } from 'vitest'
import { templateEngine } from './engine'

// The two answers differ only on the template's own locals.
const LOCALS: [template: string, read: string[], outside: string[]][] = [
  ['{% for p in list %}{{ p.phrase }}{% endfor %}', ['list', 'p'], ['list']],
  ['{% assign y = len %}{{ y }}', ['len', 'y'], ['len']],
  ['{% if a %}{% assign len = "x" %}{% endif %}{{ len }}', ['a', 'len'], ['a']],
]

describe('readVariables and outsideVariables', () => {
  it.each(LOCALS)('%s', (template, read, outside) => {
    expect(templateEngine.readVariables(template)?.toSorted()).toEqual(read)
    expect(templateEngine.outsideVariables(template)?.toSorted()).toEqual(outside)
  })

  it('agree on what is not a read', () => {
    for (const template of [
      '{% comment %}{{ len }}{% endcomment %}',
      '{% # {{ len }} %}',
      '{% raw %}{{ len }}{% endraw %}',
      '{{ "len" }}',
      '{% assign len = "a" %}',
      '{% capture len %}a{% endcapture %}',
    ]) {
      expect(templateEngine.readVariables(template)).toEqual([])
      expect(templateEngine.outsideVariables(template)).toEqual([])
    }
  })

  it('read whitespace-controlled tags and reduce a property to its root', () => {
    const template = '{%- if len == "short" -%}{{- story.title }}{%- endif -%}'
    expect(templateEngine.readVariables(template)?.toSorted()).toEqual(['len', 'story'])
    expect(templateEngine.outsideVariables(template)?.toSorted()).toEqual(['len', 'story'])
  })

  it('give null for a template that does not parse', () => {
    expect(templateEngine.readVariables('{% if %}')).toBeNull()
    expect(templateEngine.outsideVariables('{% if %}')).toBeNull()
  })
})
