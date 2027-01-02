# A row wrapped by `flex-basis` wraps on web alone

A `flex-row flex-wrap` whose last item has a basis wider than the room
left, such as `shrink grow basis-[396px]` beside a button, puts that item
on a line of its own in a browser. On Android it stayed on the first line
at 360 and 411 dp, drawn narrower, with an inline `flexBasis` as well.

Read from Yoga's source (React Native 0.83.6), not stepped through: an
ancestor can measure the row once with no width before it lays it out
with one.
`computeFlexBasisForChild` in `CalculateLayout.cpp` takes the style's
basis only when the row's width is known, and otherwise measures the
child's content. It keeps the first answer for the whole layout, so the
line break is decided by the content's width and the basis never counts.

## How to apply

- Don't use `flex-basis` as a breakpoint. Keep one line at every width,
  or pick the layout from a measured width or `useTier()`, as `FormRow`
  does.
- Storybook runs in a browser, so no play sees this. Look at a wrapped
  row on a device or the emulator.
