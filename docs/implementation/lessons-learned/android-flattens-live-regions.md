# Android flattens a live region off a layout-only `View`

A `View` with `role="status"` and `aria-live="polite"` (or
`accessibilityLiveRegion`) announces on web and stays silent under
TalkBack, with nothing in the logs. React Native's Fabric renderer
flattens a `View` whose props are layout-only into its parent, and a
live region doesn't count as a reason to keep it, so the native node
that would carry the live region never exists.

Seen on an Android AVD with TalkBack 16 at Slice 7.4's review: the
provider card's Test line, in a region with `collapsable={false}`,
was spoken ("Testing…", then "Couldn't reach the provider."), and
TalkBack logged the change with `nodeLiveRegion=1`. With only
`collapsable={false}` removed, the region's node was gone from the
accessibility tree, the line's `TextView` sat directly in the parent,
and nothing was spoken (`nodeLiveRegion=0`). The shared `SaveBar`'s
status region, which has no `collapsable={false}`, changed from
"1 unsaved change" to "2 unsaved changes" with no announcement.

## Why

Fabric's view flattening keeps a native view only for props that need
one, and in React Native 0.83 a live region and the `status` role
aren't among them (`ViewShadowNode.cpp`'s `formsView` and
`formsStackingContext`), so the region is merged into its parent; the
A/B above shows the effect. A conditionally mounted line has the same problem from the
other side: a node that appears inside a parent that isn't a live
region announces nothing, and `role="alert"` maps to no live region on
Android.

## How to apply

- Give every live region `collapsable={false}`, and keep it mounted
  before the change it announces: render the region always and swap
  its content (empty when idle), never mount the region with its text.
- Use `aria-live="assertive"` for an error line, `polite` for a
  status line; `role="alert"` alone doesn't announce on Android.
- `components/reader/branch-chip.tsx` keeps its anchor the same way.
- Verify on a device. Turn TalkBack on (below), set its developer
  settings' log output level to VERBOSE, and read the `talkback`
  lines in logcat: a spoken change logs `windowContentChanged` with
  `nodeLiveRegion=1` (polite) or `2` (assertive). A node missing from
  `uiautomator dump` is missing for TalkBack too. Turn it off with
  `settings delete` and `accessibility_enabled 0`, and set the log
  level back.

```sh
adb shell settings put secure enabled_accessibility_services \
  com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService
adb shell settings put secure accessibility_enabled 1
```

Regions still exposed are listed in roadmap M9.2's inline status bullet
([`roadmap.md`](../roadmap.md#m9--storybook--per-surface-visual-polish--ship-gate)).
