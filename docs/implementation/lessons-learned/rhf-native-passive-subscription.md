# A react-hook-form field mounted with a `form.reset` misses it on native

A field that mounts in the same commit as a parent's layout-effect
`form.reset` keeps showing the values from before the reset on
Android, while web shows the new ones. The symptom is fields one row
behind: the first open of a row shows the blank or previous draft,
and each later switch shows the row before it.

## Why

react-hook-form 7.81 picks its effect hook once, at module load
(`node_modules/react-hook-form/dist/index.esm.mjs`):

```js
var isWeb =
  typeof window !== 'undefined' &&
  typeof window.HTMLElement !== 'undefined' &&
  typeof document !== 'undefined'

const useIsomorphicLayoutEffect = isWeb ? React.useLayoutEffect : React.useEffect
```

`useWatch` (behind every `Controller`'s `field.value`), `useFormState`,
`useFieldArray` and `useForm` all subscribe to the form in
`useIsomorphicLayoutEffect`. On native that is a passive effect.
`useWatch` reads the form's values once, in its `useState` initializer
at mount, and afterwards changes only when its subscription fires.

So in one commit, with a host that resets the form in
`useLayoutEffect` when its row changes:

1. The new fields render and read the previous row's values.
2. Layout effects run, children first. On web the fields subscribe
   here, then the parent's reset notifies them and they re-render with
   the new row before paint. On native the reset runs with no field
   subscribed.
3. Passive effects run: on native the fields subscribe now, after the
   reset, and nothing tells them it happened.

A field that was already mounted before the switch is subscribed and
does see the reset, which is why a detail pane that keeps its fields
mounted across a row switch looks fine.

## How to apply

Mount the fields after the reset, gated on the row the form holds
rather than the row that is selected.
[`use-row-save-session.ts`](../../../hooks/use-row-save-session.ts)
tracks it in state set from a `useLayoutEffect` keyed on `rowKey`: the
re-render it causes waits for the whole layout phase, so it follows
the reset, and lands before paint. It exposes the result as
`formHoldsRow`, which stays true as the row a create just wrote opens:
the fields are mounted already, and a remount would drop the focus of
whoever still types. Its hosts gate on it:

- [`row-detail-frame.tsx`](../../../components/compounds/row-detail-frame.tsx)
  mounts World's and Plot's tab content only while it is true, which
  covers a create's tab switching during render as the create starts.
- The Chapter Timeline's
  [`use-chapter-row-session.ts`](../../../components/chapters/use-chapter-row-session.ts)
  derives `formRowId` from it, and
  [`chapter-card.tsx`](../../../components/chapters/chapter-card.tsx)
  renders its editor only when `formRowId` names its own row.

A host that mounts fields outside the frame gates on `formHoldsRow`
too.

Test it in two halves. Storybook runs react-hook-form's web path, so
no story can show the bug, and the `unit` project cannot render the
host's chrome
([unit project and RN-Web chrome](./unit-project-no-rn-web-chrome.md)):

- A story pins the host's gate from both sides: with the form still
  holding another row, the host mounts no field
  (`TabContentWaitsForItsRow` in
  [`row-detail-frame.stories.tsx`](../../../components/compounds/row-detail-frame.stories.tsx),
  `FieldsWaitForTheirRow` in
  [`chapter-card.stories.tsx`](../../../components/chapters/chapter-card.stories.tsx));
  once it holds this row, the fields show.
- A unit test with its own small host pins the "form holds the row"
  signal on react-hook-form's native path. Force that path under
  jsdom: hide `window.HTMLElement` in `vi.hoisted`, before the imports
  evaluate react-hook-form, then restore it before rendering. Pair it
  with a canary that mounts the fields without the gate and expects
  the stale value, so the test fails loudly if react-hook-form ever
  stops taking the native path there. Shipped shape in
  [`use-row-save-session-fields.test.tsx`](../../../hooks/use-row-save-session-fields.test.tsx).

Surfaced in Slice 5.7.
