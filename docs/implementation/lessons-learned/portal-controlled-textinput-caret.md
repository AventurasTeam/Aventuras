# Controlled TextInput inside a portal loses the caret on Android

A controlled `TextInput` rendered inside a portal — which means every
Sheet, Select, and popover form — walks the caret one position left on
any mid-string edit on Android. A bottom Sheet's portal is
`@gorhom/portal`'s; a Dialog's (a right-anchored Sheet is one), a
Select's and a Popover's is `@rn-primitives/portal`'s.
Backspace between `u` and `h` in `Buh` deletes the right character
but parks the caret before `B`; inserting mid-string lands the new
character one slot early. End-of-string edits are unaffected, and
web is unaffected, which is why the bug survived desktop testing. A
bottom Sheet's portal hands a `value` on a commit late on web too; what
that does to a field there is untested.

**Why.** RN's `useTextInputStateSynchronization` assumes the
consumer's `setState` (from `onChangeText`) and its own
`setLastNativeText` land in the same React commit — then
`lastNativeText === props.value` and no native write happens. The
portal breaks that assumption: the consumer's state lives outside
the portal, and children re-render through the portal store, so the
new `value` reaches the mounted TextInput one commit late. In the
intermediate commit `lastNativeText !== props.value`, and the sync
effect calls `setTextAndSelection` with a **current** event count —
native accepts the stale text, then the late commit rewrites it
again. Two full text replacements per keystroke; the selection
restore loses one position.

## The bisect (device-verified, 2026-08)

- Backspace-specific handling — **out**: mid-string insert faults
  identically.
- `Input`'s wrapper — **out**: a bare controlled `TextInput` in the
  same sheet faults identically.
- gesture-handler's wrapped TextInput — **out**: swapping it out
  changed nothing.
- gorhom BottomSheet — **out**: a right-anchored sheet is a plain
  Dialog with no gorhom and faults identically.
- Controlled round-trip through the portal — **cause**: the same
  field uncontrolled is correct.

## The fix

`components/ui/controlled-text-sync.native.ts` (consumed by `Input`
and `Textarea`): never hand `value` to the native TextInput. Pass a
frozen `defaultValue`, track the native text and event count from
`onChange`, and push imperatively — the same `setTextAndSelection`
command RN's own `clear()` uses — only when `value` diverges from
the last native text: clear buttons, resets, programmatic fills.
Web keeps the plain controlled passthrough
(`controlled-text-sync.ts`); React DOM applies controlled values
synchronously. That doesn't make a bottom Sheet's portal synchronous:
`@gorhom/portal` has no web variant, and a field in one on web is
untested.

Verified on device: caret holds on backspace + insert mid-string in
a gorhom sheet (`app/dev/sheet.tsx` probes), while the bare
controlled TextInput next to it still faults; SearchableOverlayList's
clear X (the divergence-push path) empties the field with focus
retained and typing resumes cleanly.

## Contract and known limits

- While the field is focused and being typed in, **native text is
  authoritative**: a `value` that arrives before the next key cannot
  revert a keystroke. A later one can, as below. A consumer that
  transforms text in `onChangeText` (uppercase, filtering) will still
  sync, but the caret jumps to the end on each divergence — no such
  consumer exists today.
- A programmatic write racing an in-flight keystroke event can be
  dropped by native's event-count guard (state stays consistent; the
  write is lost). The window is one event round-trip.
- The late commit can still undo a key. If a second key lands before the
  first one's `value` has come through the portal, that older `value`
  differs from the native text and is pushed over it. Sent as key events
  back to back, `abcdef` ended as `bcdef` in 2 of 30 tries in a Sheet.
  A field whose state is held inside the Sheet, Dialog or Popover doesn't
  meet it.
- `defaultValue` is frozen per mount. Re-keying the inner TextInput
  (e.g. flipping an adornment between `null` and a node) would
  restore stale text — already a banned pattern per
  [Input adornment DOM identity](./input-adornment-dom-identity.md).

## How to apply

A field that keeps its own text and rewrites it from its `value`, as
`NumberInput` does, meets the late commit whatever the sync does: inside
a Sheet, Dialog or Popover it has to read that `value` inside the portal,
from a store or a component that is itself a child of it (`StepValues` in
`components/diagnostics/probe/simulate/simulated-capture.tsx`).

Text fields must route through `Input` / `Textarea` — never a raw
controlled `TextInput` — anywhere a portal is or may be in the
ancestry (sheets, selects, dialogs, popovers). `TagInput` still
holds a raw controlled `TextInput`; it currently mounts only on
plain screens (wizard step-world), and must adopt
`useControlledTextSync` before it is ever placed inside an overlay.

Related: [rn-primitives' native Portal drops custom contexts](./rn-primitives-portal-context.md)
for the other way this portal architecture diverges from render-site
expectations.
