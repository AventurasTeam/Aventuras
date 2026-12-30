# Controlled TextInput inside a portal loses the caret and keys

A controlled `TextInput` rendered inside a portal — which means every
Sheet, Select, and popover form — walks the caret one position left on
any mid-string edit on Android. A bottom Sheet's portal is
`@gorhom/portal`'s; a Dialog's (a right-anchored Sheet is one), a
Select's and a Popover's is `@rn-primitives/portal`'s.
Backspace between `u` and `h` in `Buh` deletes the right character
but parks the caret before `B`; inserting mid-string lands the new
character one slot early. End-of-string edits are unaffected.

Web has the same fault in a **bottom Sheet** alone, which is every Sheet
in a window under 640 px. There a word typed into the middle ends up at
the end at any typing speed ("old " into "the town" gives "the
otownld "), an IME's word and a dead key come out garbled, and an undo
does nothing. A Dialog, a Select's list and a Popover are safe on web:
Radix portals them with React's own `createPortal`, which hands on in the
same commit. `@gorhom/portal` has no web variant, and neither has
`@rn-primitives/portal`, which carries an inline combobox's list on web
too (`components/ui/searchable-overlay-list.tsx`); its field sits outside.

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

## The second fault: a late value over newer keys

Holding `value` back from RN and pushing it only where it differed from
the native text cured the caret and left the late commit itself. On a
slow device a second key lands before the first one's `value` is through
the portal. That older `value` then differs from the native text and was
pushed over it, with a current event count and the caret at the end, so
native took it. The keys that followed built on the older text: letters
went missing, a word typed into the middle ended up at the end, and
`131072` was saved as `12`.

How wide the window is depends on the portal. On a device every key
reaches React at default priority, so the portal's effect waits for a
later task and a key can land before it. `@rn-primitives/portal` hands on
through a store, which is that one wait; `@gorhom/portal`'s reducer adds a
second. On the emulator, held to slow cores, a Sheet lost keys in up to 13
of 25 tries, and in 15 of 24 for a word typed into the middle. A Dialog
and a Popover did in one of 25 now and then, and a Dialog in 7 of 25 for
such a word.

## The fix

`components/ui/controlled-text-sync.native.ts` (consumed by `Input`
and `Textarea`): never hand `value` to the native TextInput. Pass a
frozen `defaultValue`, copy the native text and event count out of
`onChange`, and push the host's `value` with `setTextAndSelection`, the
command RN's own `clear()` uses, only where it differs **and the last key
is answered**.

While a key is unanswered, `value` is older than the host's own state,
which has every key already. So nothing in it is worth pushing, whatever
it says. Two things answer a key:

- **The host's echo of it.** That is the usual one, and the sooner.
- **A transition started in the change handler,** for a key the host
  refused, or whose echo leaves `value` as it was. React renders one only when
  nothing more urgent is left, and it runs pending effects before it
  decides, so every portal on the way has handed its children on by then.
  A timer can't say that: over three portals it fires too early. But a
  screen that updates without a gap, as a streaming reply may on a slow
  phone, keeps a transition waiting, which is why the echo counts too.

Once the last key is answered the two agree, or the host meant the
difference: a clear button, a reset, a filled-in suggestion, a refused
key.

A Sheet that the app dismisses (a button, Back, Escape) never answers.
gorhom drops every update from `dismiss()` on, while the field stays
mounted and focused, so `Sheet` says so through `LayerExitContext`
(`components/ui/layer-exit.ts`) and the sync leaves such a field alone. A
drag or a tap on the scrim closes it without `dismiss()`, and updates go
on until it is gone.

**Web** (`controlled-text-sync.ts`) keeps the field controlled, so React
DOM still writes `value` back after every key. In a bottom Sheet, told by its
`LayerExitContext`, it hands React DOM the field's own text until the last
key is answered, by the same two answers, and the host's `value` from then
on. So nothing is written into the element while keys are under way, and
its caret, composition and undo steps stand. Any other field is handed
`value` as it comes.

## A submit waits for the last key

The keys are safe in the field and in the host, and Enter could still save
without the last one: the submit handler closes over the text of its
render, and through a portal that render is older than the key. `131072`
and Enter stored `13107`.

So the sync takes the field's `onSubmitEditing`
(`components/ui/held-submit.ts`). With no key unanswered the handler runs
at once. Otherwise the submit waits for the same two answers as above,
and what runs is the handler of the render that brought the answer: a
host that takes no submit by then runs nothing, and a second Enter makes
no second run until the first has run.

That handler closes over the whole text where the field's `value` and the
handler come from one render, as over a host's own state. It doesn't
under react-hook-form: a `Controller` in a portal re-renders the field
with the new value ahead of the screen that built the handler. So a submit
there judges the form's own values (`getValues`), never a watched one.

- **On web a field that takes its Enter in `onKeyPress`**
  (`webSubmitOnEnter`, which keeps the focus) is covered by its
  `onSubmitEditing`: the held Enter runs that one, so both submit the same.
- **A key typed after such an Enter** is left out, unless React renders it
  together with the answer.
- **A field that goes takes its submit with it,** and so does a Sheet that
  the app dismisses.
- **On a screen that updates without a gap a refused key holds Enter
  back** until the next pause, since only the transition answers it.
- **A button isn't covered.** Its `onPress` has the same closure, and
  `Save` tapped right after the last key stores the text without it.
- **Nor is a commit on blur,** and Enter blurs a native field that doesn't
  set `submitBehavior`.
- **The event is kept with `persist()`.** Its handler runs in a passive
  effect of the field, after every layout effect of that commit and before
  the host's own passive ones: it can't rely on a ref that the host writes
  in one of those. In a layout effect it lost a pick: a list over a field
  writes the typed text to its host in a layout effect of its own, a
  parent's and so later, over what the held Enter had just picked.
- **What Enter picks has to be settled in the render of its text.** The
  searchable list moved its highlight in an effect after it, and an Enter
  in between picked by the text before the last key, `#12` for `#120`.

On the emulator held to four slow cores, saved without the last key
(2026-12-30):

| Gap after the last key | Enter before | Enter now | `Save` tapped |
| ---------------------- | ------------ | --------- | ------------- |
| 40 ms, a Sheet         | 9 of 10      | 0 of 10   | not run       |
| 80 ms, a Sheet         | 8 of 10      | 0 of 10   | 9 of 10       |
| 80 ms, a Dialog        | 6 of 10      | 0 of 10   | not run       |
| 150 ms, a Sheet        | 10 of 10     | 0 of 10   | 10 of 10      |
| 300 ms, a Sheet        | not run      | not run   | 6 of 10       |
| 500 ms, a Sheet        | not run      | not run   | 0 of 6        |

A commit outside the sync, with no portal at all, has a shorter form of
this fault on Android: each key renders in a task of its own, and an Enter
can come before it. `TagInput` made the tag `tow` of `town` in 5 of 10
tries at 40 ms on slow cores. The event brings the field's own text, so
such a commit takes that one and never its state. A blur's event has no
text on native, where the `onEndEditing` right after it does:
`leaveCommitProps` (`components/ui/leave-commit.ts`) picks the right one.

`app/dev/sheet.tsx` has the caret probes for a device: a synced field, a
bare controlled one that still faults, and an uncontrolled one.

## Contract and known limits

- **A host sets `value` in the change handler itself.** One that sets it
  later, after a timer, a promise or in its own transition, reads as
  refusing the key, and the key is taken back.
- **And it doesn't write it again from a passive effect.** A key that
  lands before that effect is undone in the host by the text from before
  it, and the sync shows what the host holds, with no layer needed. The
  inline combobox did, which is how a Category is typed on a native
  tablet: 8 of 10 tries came out wrong on slow cores. It syncs in a layout
  effect now, which runs before the next key can.
- **It gives a field its text at the mount.** One that opened empty and
  was filled by an effect right after stayed empty on Android: the push
  went out and never showed.
- **A host that changes or refuses a key wins** once typing rests, also
  where there is no layer: the field shows what the host holds. The caret
  stays where native keeps it, in proportion on Android and counted from
  the end on iOS (read in RN's source, not run); web puts it at the end. A
  push at rest puts it at the end.
- **In a bottom Sheet on web a refused key shows for a frame or two**
  before it goes, and takes a key typed meanwhile with it. One host is
  there: the reader's world-time editor, whose fields
  (`TierTupleInput`) drop a stray `-`. Elsewhere on web it goes
  before it is drawn.
- **A write that a later key overtakes is lost in the host**, not in the
  sync: that key's event carries the text from before the write, and the
  host takes it. The window is one trip through the portal, or one event
  round-trip where there is none. If the keys typed meanwhile spell the
  written text, the write passes for their echo, and the field shows an
  older text for a commit.
- **Never keep the event** without `persist()`. React Native's renderer
  empties it after the handlers and uses the same object for the next one,
  so a kept event throws on `nativeEvent.eventCount` and can't tell two
  keys apart. A react-dom test doesn't show it unless its field does the
  same.
- `LayerExitContext` doesn't cross `@rn-primitives/portal`, so a field in
  a Popover or Dialog opened from a Sheet isn't told that the Sheet is
  closing under it. No screen has one.
- While a transition is kept waiting, by updates without a gap or by one
  that suspends elsewhere, a key without an echo of its own keeps a write
  back, and the next key undoes that write. Such a key was refused, or its
  text was `value` already: `a`, `ab`, `a` within one render. The app has
  no `Suspense` boundary of its own.
- **A render that throws answers too early.** React then renders again at
  once with every update it holds, transitions included, also under an
  error boundary. In a layer the older `value` then goes over the key. The
  app has no error boundary, so a throw takes the whole screen.
- `defaultValue` is frozen per mount. Re-keying the inner TextInput
  (e.g. flipping an adornment between `null` and a node) would
  restore stale text — already a banned pattern per
  [Input adornment DOM identity](./input-adornment-dom-identity.md).
- `act` flushes a transition together with everything else, and Testing
  Library's `fireEvent` runs in it, so a test of this window has to leave
  both out (`controlled-text-sync.native.test.tsx`). A second `render` is
  a React root with a queue of its own, so a busy screen has to share the
  field's.

## How to apply

A layer over `@gorhom/portal` provides `LayerExitContext`, as `Sheet`
does. Its ref reads true while the layer keeps a field mounted and hands
nothing on, and on web its presence alone turns the sync on: without it a
field there has the web fault.

A field that keeps its own text and rewrites it from its `value`, as
`NumberInput` does, meets the late commit whatever the sync does. It
keeps every digit, but the text can come back respelled: `1,25` typed
fast as `1.25`. Inside a layer, read that `value` inside the portal, from
a store or a component that is itself a child of it (`StepValues` in
`components/diagnostics/probe/simulate/simulated-capture.tsx`).

Text fields must route through `Input` / `Textarea` — never a raw
controlled `TextInput` — anywhere a portal is or may be in the
ancestry (sheets, selects, dialogs, popovers). `TagInput` still
holds a raw controlled `TextInput`; it mounts only on plain screens (the
wizard, World, Story Settings, a chapter's card), and must adopt
`useControlledTextSync` before it is ever placed inside an overlay.

Related: [rn-primitives' native Portal drops custom contexts](./rn-primitives-portal-context.md)
for the other way this portal architecture diverges from render-site
expectations.
