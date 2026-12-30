# A native parent doesn't count a `min-height` over a shorter `height`

A box with `height: 40` and `min-height: 44` draws 44 px on Android and
iOS, but its parent sizes itself as if the box were 40. What follows
the box overlaps it by the difference, and a scroller round it cuts its
bottom edge. On web CSS counts the 44, so Storybook shows nothing.

The cause is in Yoga (React Native 0.83.6). A parent measured with an
exact width and no exact height skips the flex step (`canSkipFlex` in
`CalculateLayout.cpp`) and adds up its children's raw flex basis. For a
child with a definite height that basis is the height. The child's
`min-height` is applied only when the child itself is laid out, after
the parent has its size. Built from RN's own source and run on a phone
`Select` in six hosts, `h 40 + min-h 44` left every host short: 4 dp at
regular density, 8 dp at compact. `h 44` alone and `min-h 44` alone came
out right in all six.

## How to apply

- Give a box one height class. The phone tap floor on a control that has
  a set height (`Button`, `Input`, `Select`) is `h-touch`, never
  `min-h-touch`: `cn` lets it replace the control's own `h-control-*`.
- `h-touch` is a fixed 44 px, so it lowers a control that is already
  taller. A `md` control is 48 px at comfortable density: give it
  `h-touch` at compact only (`phoneTriggerHeight` in
  `components/ui/select.tsx`).
- `min-h-touch` is right on a box with no set height, such as a row or a
  link that grows with its text.
- jsdom lays nothing out and a browser counts the floor, so no test here
  sees the overlap. Test the classes the control is handed
  (`components/diagnostics/phone-tap-height.native.test.tsx`), or look
  on a device.
