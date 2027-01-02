# Yoga drops the `flex-basis` of a row's only flexible child

A `flex-row flex-wrap` whose label has `shrink grow basis-[396px]` beside
a rigid icon button puts the label on a line of its own in a browser
below 440 px. On Android it stayed on the first line at 360 and 411 dp,
drawn narrower, with an inline `flexBasis` as well.

The cause is a shortcut in Yoga (React Native 0.83.6,
`computeFlexBasisForChildren` in `CalculateLayout.cpp`). When the row's
width is exact and one child alone is flexible, with both grow and
shrink above zero, Yoga sets that child's basis to 0 and never reads the
style's. The line break is decided by basis, so the row never wraps.
Built from RN's own source, the same row wraps at 360 and 411 dp once
the shortcut is off, once a second child can shrink, or once the label
has `shrink-0` with a `max-w-full`. Only the first form ran on a device.

## How to apply

- Don't count on a wrap by `flex-basis` where one child alone grows and
  shrinks. Give a second child `shrink`, or the growing one `shrink-0`
  and a maximum width, and look at it on a device.
- Storybook runs in a browser, which has no such shortcut, so no play
  sees the difference.
