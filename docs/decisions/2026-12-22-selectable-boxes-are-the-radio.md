---
summary:
  'Build a selectable option box with `RadioCard`, never as a label around an `sr-only` radio, which
  can shift the panel on focus.'
scope: [src/lib/components]
---

# Make a selectable option box the radio itself

## Context and Problem Statement

Option boxes were labels around an `sr-only` radio. That class positions the radio absolutely, so
when nothing between it and the scrolling element is positioned, the radio stays behind as the panel
scrolls. In a `ScrollArea` it lands in the root, which is `overflow-hidden` but still scrolls to
reveal a focused element. Tapping a box then shifts the panel's content up and leaves an empty band
under it, with no way to scroll back. How should a box be built?

## Considered Options

- The box is the radio item (`RadioCard`)
- A label around an `sr-only` radio, as before
- The same label, with `relative` on it
- `overflow: hidden` on `html`

## Decision Outcome

Chosen option: "The box is the radio item (`RadioCard`)", because the bits-ui item already renders a
`<button role="radio">` that can be styled, so there is nothing to hide and nothing to misplace.

`relative` on the label also keeps the radio in place, but every new copy has to remember it.
`overflow: hidden` on `html` has no effect, since the document is not what scrolls.

### Consequences

- Good, because focus, the focus ring and the tap target are one element.
- Good, because the box and its states are defined once.
- Bad, because the box's content sits in a `<button>`, so it is limited to phrasing content: `span`,
  not `div`.

## More Information

A radio that shows its ordinary round control beside a label is not affected.
