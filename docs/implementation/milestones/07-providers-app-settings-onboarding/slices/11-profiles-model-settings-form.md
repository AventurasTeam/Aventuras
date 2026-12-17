# Slice 7.11 — Profiles, Assignments and the model settings form

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:**
  [Slice 7.4](./04-app-settings-shell-session.md) (the shell's tab
  registry, the per-tab save session and its section API, the landing
  parameters consumed once and re-read when they change while App
  Settings is open, and the interim picker this slice removes: C3, C6's
  first row),
  [Slice 7.6](./06-provider-adapters.md) (`reasoning` in place of
  `thinking`, no reasoning field for a model flagged off, structured
  output's wire behaviour, custom JSON sent and its reserved keys
  exported per type from `lib/ai`: C5) and
  [Slice 7.7](./07-model-lists-capability-editors.md) (the window
  editor and the `Set window` landing on Providers the form links to:
  C6's second row). Through 7.4,
  [Slice 7.3](./03-settings-write-layer.md): the operations and
  `commitAppSettingsOps`, the profile create, duplicate and delete
  writers, the favourite and custom-id writers, the capability merge,
  `PROVIDER_DEFAULTS`' type with the seed and `resetProfiles` (C2, C10).
- **Blocks:** [Slice 7.13](./13-onboarding-banners.md) (seeds from the
  entries this slice fills, and counts broken profiles by this slice's
  rule), [Slice 7.14](./14-story-overrides-fix-actions.md) (mounts the
  form on a story override, and emits the links this slice lands).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
  engine: `lib/ai/model-settings.ts` and its test, where this slice adds
  `ownerFieldsOf` and 7c.5 gives the two close keys a `'lore-mgmt'` slot
  value; 7c.5's form task waits for this slice. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
  and
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md):
  `lib/ai/index.ts`, append-only. With
  [Slice 7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md):
  7.4's tab registry and its test, 7.3's rehydrate test table and the
  `lib/actions/settings` barrel. The second to land keeps the other's
  lines (the last paragraph of Acceptance criteria).

## Goal

A user sets which model runs which agent, and with what settings, on
App Settings · Profiles. This delivers the Slider primitive, the one
model settings form that profiles and story overrides share, the
Profiles tab (the narrative card, the agent profiles, Assignments,
`Reset to defaults`, the per-profile error states), the Profiles
landings of C6, `PROVIDER_DEFAULTS`' entries (C10), and the removal of
the interim picker with `quickWireModel` and `setAssignments` (C12).

## Background

A profile holds a model and its call settings; the narrative profile
always exists (R20), agent profiles serve agents through `assignments`,
and a story's override holds the same settings in the same shape, so
one form edits both, with the fields per owner fixed by canon's owner
table. Today nothing edits a profile: the Profiles tab holds 7.4's
cut-down interim picker, whose `quickWireModel` replaces every profile
with one narrative and one agent profile and assigns all six agents to
it (`lib/actions/settings/providers.ts:122-153`); 7.4 has already
stopped it writing the default provider (C3). By the time this slice
starts, 7.3 has every write it needs, `upsertProfile` gone (C2), 7.4
the shell and the per-tab session, 7.6 the settings on the wire and 7.7
the window editor. The rulings this slice builds on (R2, R3, R8, R12,
R13, R20, R25) land in canon before the tasks they govern start (C12),
so canon, as that batch leaves it, is the authority below.

## Required reading

- [`model-settings.md → Fields`](../../../../ui/patterns/model-settings.md#fields)
  and
  [`Which fields an owner shows`](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows),
  as the canon batch leaves them (R2, R3)
- [`app-settings.md → GENERATION · Profiles`](../../../../ui/screens/app-settings/app-settings.md#generation--profiles),
  [`Narrative profile`](../../../../ui/screens/app-settings/app-settings.md#narrative-profile-always-present),
  [`Agent profiles`](../../../../ui/screens/app-settings/app-settings.md#agent-profiles),
  [`Assignments`](../../../../ui/screens/app-settings/app-settings.md#assignments),
  [`Reset Profiles to defaults`](../../../../ui/screens/app-settings/app-settings.md#reset-profiles-to-defaults)
  and
  [`Per-profile error states`](../../../../ui/screens/app-settings/app-settings.md#per-profile-error-states);
  [`Context window`](../../../../ui/screens/app-settings/app-settings.md#context-window)
  (its deep-link paragraph),
  [`Override semantic — trust-the-user`](../../../../ui/screens/app-settings/app-settings.md#override-semantic--trust-the-user),
  [`Custom model id + favorites + fetch refresh`](../../../../ui/screens/app-settings/app-settings.md#custom-model-id--favorites--fetch-refresh)
  and
  [`Mobile expression`](../../../../ui/screens/app-settings/app-settings.md#mobile-expression)
- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage):
  `ModelSettings`, the profile shape, `assignments`, the
  reset-to-defaults seed map and its semantics
- [`onboarding.md → What gets seeded silently`](../../../../ui/screens/onboarding/onboarding.md#what-gets-seeded-silently)
  and
  [`Data-model touchpoints`](../../../../ui/screens/onboarding/onboarding.md#data-model-touchpoints)
- [`story-settings.md → An override row`](../../../../ui/screens/story-settings/story-settings.md#an-override-row),
  for what 7.14 needs from the form
- [`architecture.md → The window figure`](../../../../architecture.md#the-window-figure)
  and [`Detection`](../../../../architecture.md#detection);
  [`generation-pipeline.md → Two retry tiers`](../../../../generation-pipeline.md#two-retry-tiers-both-at-phase-level)
  (what an unset timeout means);
  [`chapter-close.md → Tool calling`](../../../../memory/chapter-close.md#tool-calling)
- [`provider-model-picker.md → Trigger`](../../../../ui/patterns/provider-model-picker.md#trigger)
  (its broken-config variants),
  [`Favorites pinned section`](../../../../ui/patterns/provider-model-picker.md#favorites-pinned-section)
  (the broken favourite) and
  [`Edge states`](../../../../ui/patterns/provider-model-picker.md#edge-states)
- [`forms.md → Inline-row exceptions`](../../../../ui/patterns/forms.md#inline-row-exceptions),
  [`Tighter accordion-body label scope`](../../../../ui/patterns/forms.md#tighter-accordion-body-label-scope)
  and [`Select primitive`](../../../../ui/patterns/forms.md#select-primitive);
  [`accordion.md → Card vs strip — composition`](../../../../ui/patterns/accordion.md#card-vs-strip--composition)
  and [`Single vs multi-open`](../../../../ui/patterns/accordion.md#single-vs-multi-open);
  [`alert-dialog.md → Body text`](../../../../ui/patterns/alert-dialog.md#body-text),
  [`Busy`](../../../../ui/patterns/alert-dialog.md#busy) and
  [`Copy contract`](../../../../ui/patterns/alert-dialog.md#copy-contract)
- [`save-sessions.md → Session semantics`](../../../../ui/patterns/save-sessions.md#session-semantics),
  [`Invalid draft`](../../../../ui/patterns/save-sessions.md#invalid-draft)
  and
  [`Navigate-away guard`](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
- [`component-inventory.md → Primitives — build-ready`](../../../../ui/component-inventory.md#primitives--build-ready)
  and [`Compounds — build-ready`](../../../../ui/component-inventory.md#compounds--build-ready)
- [`code-conventions.md → Component folder taxonomy`](../../../../code-conventions.md#component-folder-taxonomy),
  [`i18n discipline`](../../../../code-conventions.md#i18n-discipline),
  [`Testing discipline`](../../../../code-conventions.md#testing-discipline)
  and [`Forms`](../../../../code-conventions.md#forms)
- [`testing.md → Coverage`](../../../../testing.md#coverage-thorough-not-exhaustive),
  [`Fixture + seed contract`](../../../../testing.md#fixture--seed-contract),
  [`Mock LLM`](../../../../testing.md#mock-llm),
  [`Selector strategy`](../../../../testing.md#selector-strategy) and
  [`Tier 1 — assert in the database`](../../../../testing.md#tier-1--assert-in-the-database)
- The milestone's contracts it consumes:
  [C2](../milestone.md#c2--settings-writes),
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  and [C5](../milestone.md#c5--model-settings-on-the-wire); those it
  provides: [C6](../milestone.md#c6--settings-deep-links)'s two Profiles
  rows and [C10](../milestone.md#c10--provider-defaults)'s entries, with
  its empty-list rule (R25); those it follows:
  [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips); the
  [Definition of done](../milestone.md#definition-of-done) (Profiles,
  Fix links land) and the [Open questions](../milestone.md#open-questions)
  (R2, R3, R6, R8, R12, R13, R20, R25, R26; Model ids for the defaults)
- Lessons:
  [Native-module RN libs need a dev-client rebuild before import](../../../lessons-learned/native-dep-expo-link.md#how-to-apply),
  [Vite eagerly bundles a runtime-guarded `require()`](../../../lessons-learned/storybook-vite-eager-guarded-require.md#how-to-apply),
  [Input adornment DOM identity](../../../lessons-learned/input-adornment-dom-identity.md#fix),
  [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply),
  [`className` on a Reanimated `Animated.*` is silently dropped](../../../lessons-learned/nativewind-classname-on-animated-view.md#how-to-apply),
  [A react-hook-form field mounted with a `form.reset` misses it on native](../../../lessons-learned/rhf-native-passive-subscription.md#how-to-apply)
  and [No "harmless" id leaks](../../../lessons-learned/no-harmless-id-leaks.md#how-to-apply)

## Scope: in

The tasks a ruling governs wait for the canon batch (C12): the form's
fields (R2, R3), the Profiles tab and Assignments (R8, R12, R13, R20,
R25), and the picker's empty-list rule (R25). The Slider and the owner
table don't.

**The Slider primitive (the first task).** `components/ui/slider.tsx`,
the slider row of
[`forms.md`](../../../../ui/patterns/forms.md#inline-row-exceptions):
a track and a numeric input inline with each other.

- The dependency: `@react-native-community/slider` at the version Expo
  SDK 55 pins (`5.1.2`, `node_modules/expo/bundledNativeModules.json`),
  added with `npx expo install`. It has a native module, so the Android
  dev client is rebuilt before any screen imports it (the dev-client
  lesson; whether it needs a config plugin is the package's own
  answer), and the task proves it on the slot AVD. The lockfile's
  version set is diffed against `HEAD` after the install, so it moves
  nothing else. The task also proves the primitive renders and
  drags in the desktop app (RN-Web) and in Storybook's Vite build, which
  pre-bundles every specifier it finds (the guarded-`require` lesson).
  If the package has no usable web path, the web side is a `.web.tsx`
  over `<input type="range">` behind the same props, recorded in
  Implementation notes.
- Props: `value` (a number, or `undefined` for unset), `onValueChange`
  (called with the same), `min`, `max`, `step`, `allowPastRange?`,
  `placeholder?`, `label` (the accessible name of the track and the
  input), `disabled?`, `disabledReason?`, `aria-invalid?`.
- **Unset.** `value` undefined renders the input empty with
  `placeholder` and the track muted with the thumb at its start.
  Clearing the input reports `undefined`.
- **Past the range.** With `allowPastRange`, a typed value outside
  `[min, max]` is kept, the thumb pins at the nearer end and a `✎ custom`
  mark shows beside the input; dragging replaces it with an in-range
  value. Without it, a typed value is clamped into the range on blur.
  The primitive takes no other validation: the form judges the value.
- The input renders whatever the value is, never swapping elements as
  the state changes (the adornment lesson): the custom mark is a stable
  element whose visibility toggles.
- Widths: the input is 80 px, and 60 px below a 1024 px container
  ([`app-settings.md → Mobile expression`](../../../../ui/screens/app-settings/app-settings.md#mobile-expression)).

**The owner table.** In `lib/ai/model-settings.ts`, beside
`overrideFieldsOf`:

- `ModelSettingsOwner`: a union on `kind`, one of
  `'narrative-profile'`, `'agent-profile'`, or `'override'` with its
  `target`, a `StoryOverrideTarget`.
- `ownerFieldsOf(owner)`: the `ModelSettings` fields that owner shows,
  read from `FIELD_SLOTS` as 7.6 leaves it, so the canon table lives in
  one place and Milestone 7c's close slice adds its slot value there.
  An override delegates to `overrideFieldsOf`.

**The model settings form.** `ModelSettingsForm` in
`components/compounds/model-settings-form.tsx`, a compound because two
domains host it. It knows no profile, name, description, `×` or save
session; the host wraps it
([`model-settings.md`](../../../../ui/patterns/model-settings.md)).

- Props: `owner`, `value: ModelSettingsDraft`, `onChange(next)`,
  `onSetWindow?(ref)`, `settingsWrapper?(fields: ReactNode): ReactNode`
  (the host's wrapper around everything below the model field, which
  7.14 uses for its collapsible block and summary line; default:
  rendered as is), `disabled?`, `disabledReason?`.
- It reads the providers from the app settings store, for the picker,
  the window line and the capabilities. Capabilities always come
  through `resolveModelCapabilities`, with 7.3's override merge (C2,
  C5), so a user's override decides what the form shows.
- **Model.** `ProviderModelPicker` over every provider. The picker's
  sources and favourites, `providerSources` and `providerFavorites` with
  their de-duplication, move from
  `components/story-settings/models-panel-state.ts:45-83` to
  `components/compounds/provider-model-picker-sources.ts` so both hosts
  import them from one place (a compound can't import a domain folder).
  Favouriting and adding a custom id call C2's writers by id at once,
  outside any session, as app-level data
  ([`story-settings.md → Agent overrides`](../../../../ui/screens/story-settings/story-settings.md#agent-overrides-empty-by-default));
  a failure logs and toasts, and a stale store reads as landed, with
  the stale warning toast, never as a failure (C2's immediate-write
  rule). A draft with no model shows the picker's placeholder.
- **An empty model list is unknown in the picker too (R25).** Canon
  draws the trigger's broken tag and the card's error state together
  ([`app-settings.md → Per-profile error states`](../../../../ui/screens/app-settings/app-settings.md#per-profile-error-states)),
  so they follow one rule: C10's fetched-list predicate, which 7.3
  exports (`cachedAt` set and at least one cached entry flagged
  `listed`; a custom id's kept entry and an entry a dimension probe
  appended carry no flag). `ProviderSource` gains `hasFetchedList`,
  which the moved `providerSources` sets from that predicate, never
  from its own test. The trigger's `model-not-in-catalog`
  (`provider-model-picker.tsx:413-420`) and a favourite's broken mark
  (`:446`) apply only when it isn't `false`, so after
  `Clear model cache`, an endpoint change or a probe on an empty cache
  neither shows. The field is a required `boolean` (made so at the
  slice review), so every source says which.
- **Temperature.** Slider, 0 to 2, step 0.05, no past-range mode; its
  maximum follows the drafted model's provider (D2 in
  [Implementation notes](#implementation-notes)).
- **Max output.** Slider, 256 to 32,768, step 256, past-range on; a
  positive whole number. Beneath it the window line, from
  `generationWindow(providers, providerId, modelId)`:
  `Context window 65,536 · detected`, `· set by you`, or
  `Context window unknown · set it in Providers`, each with a
  `Set window` link that calls `onSetWindow({ providerId, modelId })`,
  and no link when the host passes none. No line when the draft has no
  model or its provider is gone.
- **Reasoning.** A `Select` in dropdown mode: `Provider default`
  (unset) first, then `none`, `minimal`, `low`, `medium`, `high`,
  `xhigh`, `max` (R3, C5), the levels read in order from 7.6's
  `lib/ai/reasoning.ts` and labelled by this slice's locale keys, since
  7.6 ports no labels. Its rendering follows the model's resolved
  `reasoning`: `true` shows it; `false` hides it and shows
  `Reasoning: not supported`, with a line that no level is sent to this
  model, since a model flagged off gets no reasoning field whatever is
  stored (C5); absent, or no model, shows it with
  canon's note that capability data is unavailable and the level applies
  if the model supports it. Hiding it leaves the stored value as it is,
  and re-picking a model re-evaluates the rule.
- **Timeout.** Slider, 5 to 300 seconds, step 5, past-range on; a
  positive whole number of seconds. Unset, its placeholder says what the
  call falls back to: `no limit` for a narrative owner, `300 s` for an
  agent owner.
- **Structured output** (owners that show it). A `Select` in segment
  mode with two options, `In the prompt` and `Native` (R2). `Native`
  is selected only for a stored `force-on`; unset, `auto` and a stored
  `force-off` all show `In the prompt`, and picking it writes `auto`.
  With `Native` on a model whose resolved `structuredOutput` is `false`,
  a hint says it is sent anyway (trust-the-user).
- **Advanced — custom JSON payload.** Collapsed by default. A monospace
  `Textarea` holding the object; empty means unset. Its help text names
  the reserved paths for the drafted model's provider type, read from
  7.6's `RESERVED_CUSTOM_JSON_PATHS` (C5, `lib/ai`), never a copy; with
  no model drafted, it says the reserved keys depend on the provider.
  The inline warning calls 7.6's `droppedCustomJsonPaths` with the
  type and the parsed draft, the function the sender's merge calls,
  and names each path it returns as not sent; the form holds no
  drop rule of its own, and the value still saves as typed. Text that
  isn't a JSON object
  (an array, a scalar, unparseable) shows an inline warning and is an
  invalid reason.
- **Unsetting a field.** Clearing a slider's input, picking
  `Provider default`, or emptying the custom JSON removes that field;
  structured output has no unset, since unset and `auto` behave alike.

**The form's draft.** `components/compounds/model-settings-draft.ts`,
pure and exported for 7.14:

- `ModelSettingsDraft` holds `model` (a `ModelRef`, or `null` on a
  profile with none), `settings` (the `ModelSettings` less `customJson`)
  and `customJsonText`.
- `draftOf(model, settings)`: custom JSON pretty-printed, unset as `''`.
- `parseDraft(draft, owner, stored)`: the model and the settings, or an
  invalid reason (the custom JSON, a number outside its bounds). Only a
  number that differs from `stored` is judged, so a stored value outside
  the form's bounds saves beside other changes. A field the owner
  doesn't show, or the capability hides, passes through untouched.
- `settingsPatch(stored, parsed)`: the keys to set and the keys to
  remove, the shape of C2's patch writers; `customJson` is set whole or
  removed, never merged (C2).

**The Profiles tab.** A form tab in 7.4's registry (C3), replacing the
interim picker's entry. Its components go in the App Settings domain
folder 7.4 made for the provider cards (`components/app-settings/`
unless 7.4 named it otherwise): the panel, the narrative card, the agent
profile card, the Assignments zone and the dialogs below.

- **Head.** `Profiles` with `Reset to defaults` right-aligned.
- **Narrative card.** Always present (R20), titled `Narrative profile`,
  holding the form with `{ kind: 'narrative-profile' }`. No `⋯` menu, so
  nothing can delete it.
- **Agent profiles.** A card Accordion, `type="multiple"`, with
  `+ New profile` and a count. Collapsed by default, except a profile
  created this session and a landing's target. A card's head shows its
  name, its description and its error state; its body opens with the
  name and description fields, then the form with
  `{ kind: 'agent-profile' }`. Open state keyed by profile id is pruned
  when a profile goes (the id-leak lesson).
- **The session (C3).** One section per card, a dirty label per
  changed field (`<profile name> profile <field>`); one section for
  Assignments, a dirty label per row.
  A card's operation is C2's profile patch by id: name, description,
  `modelRef` and the `settingsPatch` keys. Invalid reasons, each named
  for its card: an empty name, a name another profile has, the form's
  own reason, a changed model on a provider no longer stored. Behind
  them, C2's commit refuses an operation naming a provider or profile
  no longer stored. The window-line link and an error state's Providers
  link switch tabs by updating the mounted route's parameters
  (`router.setParams`), which the shell reads whenever they change
  (C3's link arriving while App Settings is open), so they land in
  place and a dirty tab raises the navigate-away guard as any switch
  does. The window link's parameters come from 7.7's window-link
  builder, in the C6 module 7.4 creates
  (`components/app-settings/settings-links.ts`).
- **`+ New profile`.** A Dialog with name (required, unique) and
  description, through `react-hook-form` (Forms). `Create` writes the
  profile at once through 7.3's `createProfile` (R4, C2): an agent
  profile with no model (R8) and no settings. Its card opens with the
  picker in view, showing `No model selected`. `upsertProfile` is gone
  by then (C2), and nothing on the tab merges a whole profile.
- **`⋯` Rename.** Opens the card and focuses its name field; the edit
  is a draft.
- **`⋯` Duplicate.** At once, through 7.3's `duplicateProfile`, which
  copies the stored profile under the name its caller passes:
  `<name> (copy)` through `t()`, counted up when taken. Disabled, with
  its reason, while that card has unsaved edits.
- **`⋯` Delete.** `ProfileDeleteConfirm`, an AlertDialog with props
  only, modelled on `BranchDeleteConfirm`
  (`components/reader/branch-delete-confirm.tsx`): `Delete <name>?`;
  the agents whose assignment it unsets, by name, from the stored
  assignments and the rows the tab shows, or a line saying none uses
  it; `Cancel` and `Delete profile`. Pending (`busy`, both buttons
  disabled) and failed (`Couldn't delete the profile.` inline, the
  dialog stays). The confirm calls 7.3's `deleteProfile`. After it lands,
  the deleted card's section goes with its draft, and any Assignments
  draft row naming the profile falls back to its stored value (unset,
  where that was the deleted profile too), so a later Save can't point a
  slot back at it (C2).
- **`Reset to defaults`.** `ResetProfilesDialog`, an AlertDialog: how
  many profiles go, that every assignment is replaced, and the provider
  type the defaults come from; the no-defaults copy when that type has
  no entry; a no-default-provider variant of it. The panel picks the copy
  from the default provider's type and `PROVIDER_DEFAULTS` before the
  confirm. When that provider has a fetched list (C10's predicate) and
  an entry's model id is not among `checkableModelIds` (the fetch's
  listed entries plus the custom ids), the body adds that the profiles whose model the provider doesn't
  list will seed without one. With no fetched list (after
  `Clear model cache` or an endpoint change) the defaults seed as
  written and the body adds nothing (R25, C10), which is the split
  7.3's `resetProfiles` makes. Destructive CTA
  `Reset Profiles`, pending and failed
  states as above. It runs 7.3's `resetProfiles` at once. Disabled, with
  its reason, while the tab has unsaved edits, since a reset replaces
  every row a draft names.
- **Error states (R13, R25).** On the card itself, head and envelope, on the
  narrative card too; App Settings shows no banner. One rule,
  `profileProblemsOf(profile, providers)` in `lib/ai/profile-health.ts`,
  exported from `lib/ai`, which 7.13's banner count can share. A profile
  reports the first that applies:
  1. `no-model`, `No model selected`: no `modelRef` (R8);
  2. `provider-missing`, `Provider missing`: its provider isn't stored;
  3. `key-missing`, `Provider key missing — open Providers`: a type
     other than OpenAI-compatible, whose key is optional, with an empty
     key; the link switches to Providers;
  4. `model-not-in-catalog`, Model `<id>` no longer in the provider's
     catalog: the provider has a fetched list (C10's predicate, read
     from 7.3, not restated) and the id is not among
     `checkableModelIds` (listed entries plus `customModelIds`). An empty list is unknown, not wrong (R25,
     C10): with none, the rule never fires, custom ids or a probed
     entry notwithstanding. The picker's trigger reads the same
     predicate through `hasFetchedList` (above), so the two read
     together.

  The card states read the stored profile; the picker's own trigger tag
  follows the draft.

**Assignments.** Under the agent profiles, one row per agent in
`LIVE_AGENT_IDS`, a constant this slice adds to `lib/ai/agents.ts` for
the agents some call resolves: `classifier`, `suggestion`, `lore-mgmt`,
`wizard-assist`. `translation` and `retrieval` get no row (R12); 7.14's
override picker and 7.13's banner can read the same list.

- Each row is a `Select` over the agent profiles by name. Unset, or
  naming a profile no longer stored, it reads `⚠ No profile assigned`.
  With no agent profiles at all, it says to create one.
- Save writes each changed row as its own set operation (C2), never the
  whole record. A dirty row naming a profile no longer stored is an
  invalid reason (C3).
- **The `lore-mgmt` warning.** Under the `lore-mgmt` row, canon's
  warning that the model's tool calling is off, so a chapter close can't
  start on it, when the profile the row holds, with its model as
  drafted, resolves `toolCalling` to `false` through C2's merge. An
  absent flag shows nothing: a close runs on an unknown model.

**Landings (C6).** This slice adds `slot` and `profileId` to the
shell's parameter reader, which applies them once and clears them (7.4),
and the Profiles panel resolves them with a pure
`profilesLandingOf(request, config)`, `request` the parsed link:

- `profileId=<id>`: that profile's card, opened and scrolled into view;
  the narrative card when it's the narrative profile. Ignored when no
  such profile is stored.
- `slot=<agent>`: the assigned profile's card, as above, when the agent
  has an assignment naming a stored profile; otherwise that agent's
  Assignments row, scrolled into view with its trigger focused.
  `slot=narrative` lands on the narrative card. An unknown slot, or one
  with no row (`translation`, `retrieval`), is ignored without an error.
- Both present: `profileId` wins.
- The panel resolves a landing whenever the shell hands it new
  parameters, not only on mount, since a link can arrive while App
  Settings is open (C3).
- The reader's fix for a missing provider (`Fix profile` by R8's
  amendment; `Fix default` in the code) pushes `slot=<the failing slot>` (C6),
  once 7.14 adds the slot, and lands as any `slot` does: an agent's on
  its profile or its row, the narrative's on the narrative card. Until
  then 7.4's retargeted fixes push a bare `tab=profiles`, which opens at
  the top of the tab, where the narrative card sits.
- **The builders (C6).** This slice lands the two Profiles links, so it
  adds and tests their `slot` and `profileId` builders in
  `components/app-settings/settings-links.ts`, the module 7.4 creates
  and 7.7 extends, each id through `encodeURIComponent`. 7.13 and 7.14
  import them, and 7.14 adds only the wizard's builder; no emitter
  writes the link by hand.

**`PROVIDER_DEFAULTS`' entries (C10).** In `lib/ai/provider-defaults.ts`,
where 7.3 ships the type and an empty constant: one entry per native
type, with the model ids the
developer supplies at this slice's planning, recorded in Implementation
notes. OpenAI-compatible never has one; whether NVIDIA NIM has one is
decided at the same planning. The entries decide which native types
have one: a native type without one takes the no-defaults path (C10).
An onboarding `Finish` that leaves the narrative profile without a
model, a native type with no entry or one whose default model is absent
from the fetched list among them, lands on Profiles (R6, built by
7.13). The
type is 7.3's, derived from `ModelSettings` (C10). Each entry seeds the
narrative profile,
`Fast tasks` and `Heavy reasoning`, and assigns every agent in the
registry, all to `Fast tasks` but `lore-mgmt` to `Heavy reasoning`,
unless the developer settles another matrix. Reasoning defaults, if
any, are effort levels (R3); structured output stays unset (R2).

**Removals (C12).**

- The interim picker 7.4 mounted on Profiles, with
  `components/compounds/provider-setup-form.tsx`, its stories and
  the `settings:providers.*` locale keys only it reads (its baseline
  entry was already gone, 7.3).
- `quickWireModel` and `setAssignments`
  (`lib/actions/settings/providers.ts:115-153` before this slice:
  `setAssignments` `:115-120`, `quickWireModel` `:122-153`), their exports from
  `lib/actions/settings/index.ts` and `lib/actions/index.ts`, and their
  tests in `lib/actions/settings/providers.test.ts`. `setAssignments`
  goes, replaced by C2's per-slot operation (C12). `upsertProfile` is
  7.3's to remove (C2); this slice only checks it stays gone.

**Storybook and the inventory.**

- `components/ui/slider.stories.tsx`: in range, unset with a
  placeholder, past the range with the custom mark, clamped, disabled,
  and at 1024 px and phone width.
- `components/compounds/model-settings-form.stories.tsx`: each owner;
  reasoning supported, not supported and unknown; the window line
  detected, set by you, unknown and absent; invalid custom JSON and a
  reserved key; unset fields with each owner's timeout placeholder; a
  `settingsWrapper`.
- `components/compounds/provider-model-picker.stories.tsx`: a value and
  a favourite on a provider with no fetched list, neither marked broken,
  beside today's broken stories.
- Profiles panel stories at desktop and phone width: the narrative card
  in each error state, the accordion, the Assignments zone with the
  warning and an unset row, the three dialogs in each state (the reset
  dialog with and without the seed-without-a-model line), and a landing
  on a card and on a row.
- `docs/ui/component-inventory.md`: Slider moves to Primitives —
  shipped and `ModelSettingsForm` to Compounds — shipped, each dropping
  its build-ready row in the same commit; shipped rows for the new App
  Settings compounds.

**Canon, in the same PR.** The first group belongs to the batch that
lands the rulings (C12) and is made here only where that pass hasn't.

- Owned by the batch, made here unless it already has:
  - `patterns/model-settings.md → Fields`: reasoning as an effort level
    in place of the thinking slider (R3); structured output's two
    options (R2);
  - `app-settings.md → Assignments` and its wireframe: no
    `translation` or `retrieval` row (R12);
  - `app-settings.md → Per-profile error states`: the
    states on the cards, no banner on App Settings (R13);
  - `app-settings.md → Reset Profiles to defaults` and
    `data-model.md → App settings storage`: the unset narrative
    profile, `modelRef` optional, a role's defaults taking a reasoning
    level (R3, R8, R20);
  - `app-settings.md → Per-profile error states` and
    `→ Reset Profiles to defaults`: an empty model list is unknown, not
    wrong (R25).
- This slice's own:
  - `patterns/model-settings.md → Fields`: the slider ranges and steps
    above; an unset field's empty input and its fallback placeholder;
    the reasoning control as a `Select` with `Provider default`; the
    not-supported line saying no level is sent (C5); the `Set window`
    link on every state of the window line; the `Native` hint on an
    unsupported model; the reserved-key warning beside 7.6's list;
  - `patterns/provider-model-picker.md → Trigger` (Model not in
    catalog) and `→ Favorites pinned section` (Broken favorite): a
    provider with no fetched list marks neither (R25);
  - `app-settings.md → Agent profiles`: New creates at once with no
    model; names unique; Duplicate copies the saved profile as
    `(copy)`; Rename focuses the name field; the seeded set and matrix
    as final, replacing "placeholder shapes";
  - `app-settings.md → Narrative profile`: no `⋯` menu, so the
    sentence that a blocker dialog applies to its delete goes;
  - `app-settings.md → Assignments`: the dropdown lists agent profiles;
    the `wizard-assist` row in the wireframe, which lacks it; the
    warning reads the capability override; the matrix as final;
  - `app-settings.md → Reset Profiles to defaults`: disabled while the
    tab has unsaved edits; the no-default-provider copy; the
    seed-without-a-model line only with a fetched list;
  - `app-settings.md → Per-profile error states`: the
    key-missing rule (native types only), the not-in-catalog rule (the
    picker's, with a fetched list only), the order, and
    `open Providers`;
  - `app-settings.html`'s Profiles panel: the reasoning row, the two
    structured-output options and the `wizard-assist` row, in the same
    commit as the prose;
  - `onboarding.md → What gets seeded silently`: the placeholder note
    becomes the final set; `→ Data-model touchpoints`: the
    default-model TODO goes;
  - `component-inventory.md`: the rows above.

## Scope: out

- The close switches and their presentation in the form, and the
  `'lore-mgmt'` slot value in the owner table: Milestone 7c's close
  slice.
- The form on Story Settings · Models, its collapsible block and summary
  line, the `tab=models&slot=` landing, the reader's fix actions (this
  slice lands them, 7.14 pushes them), `Fix profile` on an `unknown`
  cut-off, and the picker's force-close, broken-state scroll, section
  refresh, capability icons read through the merge and its filter
  keeping embedding-only models out of a generation slot (R26), which
  the profile cards inherit:
  [Slice 7.14](./14-story-overrides-fix-actions.md).
- Provider deletion whole: its inspector and writer, the blocker and
  impact dialogs, and what they say about the profiles a deletion
  breaks. This slice only renders the `provider-missing` state it
  leaves: [Slice 7.14](./14-story-overrides-fix-actions.md).
- The story list's banner, its profile-errors variant and its count,
  seeding at onboarding, and landing a `Finish` on Profiles for a native
  type with no entry (R6):
  [Slice 7.13](./13-onboarding-banners.md). Its E2E "Skipped setup still
  works" (Definition of done) is 7.13's too.
- `PROVIDER_DEFAULTS`' type, the seed builder and its empty-list rule
  (R25), `resetProfiles`, the profile create, duplicate and delete
  writers, deleting `upsertProfile`, `commitAppSettingsOps` and its
  stale-reference refusal, the capability merge and the
  `no-model-selected` resolver kind:
  [Slice 7.3](./03-settings-write-layer.md).
- The shell, the registry, the per-tab session and save bar, the guards,
  parameters consumed once and on a change while open, cutting the
  interim form down and stopping it writing the default provider, and
  retargeting the reader's fix links to `tab=profiles`:
  [Slice 7.4](./04-app-settings-shell-session.md).
- `reasoning` in the schema, what each setting sends (no reasoning
  field for a model flagged off), the reserved custom JSON keys and
  their per-type export: [Slice 7.6](./06-provider-adapters.md). The window
  editor and the Providers landing `Set window` opens:
  [Slice 7.7](./07-model-lists-capability-editors.md).
- Story Defaults and the App-wide limits on the Memory tab: Milestone
  7c. The `translation` row: M8. The `retrieval` row: when retrieval
  makes a call.

## Acceptance criteria

**Slider.**

- `components/ui/slider.stories.tsx`, play, in the `storybook` vitest
  project: typing past `max` with `allowPastRange` keeps the value and
  shows the custom mark; without
  it, blur clamps to `max`; clearing the input calls `onValueChange`
  with `undefined` and shows the placeholder; the input keeps focus
  while the mark appears; an arrow key on the track steps by `step`.
- On the slot AVD's rebuilt dev client, the Profiles tab drags a slider
  and types into its input without a crash; recorded in Implementation
  notes. `pnpm storybook` and `pnpm build:web` both build with the
  package in.
- The install's lockfile diff against `HEAD` adds the slider package
  and its own dependencies and changes no other package's version;
  recorded in the PR.

**Owner table and draft.**

- `lib/ai/model-settings.test.ts`: `ownerFieldsOf` per canon row, with
  literal field lists: a narrative profile and a narrative override
  without `structuredOutput`, an agent profile and an agent override
  with it.
- `components/compounds/model-settings-draft.test.ts`:
  - a draft round-trips through `draftOf` and `parseDraft`;
  - an emptied input, `Provider default` and an emptied custom JSON each
    put that key in `settingsPatch`'s remove list, and only that key;
  - custom JSON `[1]`, `3` and `{` each give an invalid reason;
    `{"a": null}` parses and keeps the `null`;
  - a changed custom JSON is set whole, never key by key;
  - a stored `force-off` and a stored narrative-owner `structuredOutput`
    survive a parse untouched;
  - a stored reasoning level survives while the model's capability
    hides the control.

**The form.**

- `components/compounds/model-settings-form.stories.tsx`, play:
  - `Native` writes `force-on`, `In the prompt` writes `auto`, and a
    stored `force-off` shows `In the prompt` selected;
  - the reasoning control is visible with a resolved `true`, hidden with
    `Reasoning: not supported` and the line that no level is sent under
    `false`, including a detected `true` turned off by a capability
    override, and visible with the unavailable note when absent;
  - on an OpenAI-compatible model the custom JSON help text names
    `max_tokens`, and `{"max_tokens": 10}` shows the reserved-key
    warning naming `max_tokens` while `{"top_k": 40}` shows none; on a
    Google model `{"generationConfig": 4}` warns and
    `{"generationConfig": {"topK": 40}}` doesn't; with no model drafted
    the help text names no key;
  - re-picking a model keeps every setting;
  - `Set window` calls `onSetWindow` with the draft's provider and
    model;
  - the window line reads `detected`, `set by you` and `unknown` from a
    detected window, a `contextWindowOverrides` entry and neither;
  - a `settingsWrapper` story renders the model field outside the
    wrapper and every other field inside it;
  - the timeout placeholder reads `no limit` for a narrative owner and
    `300 s` for an agent owner;
  - on an OpenAI-compatible model, temperature typed as `3` clamps to
    `2` on blur, while max output typed as `65536` and timeout as `600`
    keep their values with the custom mark.

**The picker's empty-list rule.**

- `components/compounds/provider-model-picker-sources.test.ts`:
  `hasFetchedList` is `true` for a provider with `cachedAt` set and
  one cached entry flagged `listed`, `false` with none or with only
  unflagged entries, `false` with custom ids only,
  and `false` for a cache holding only a probed entry with no
  `cachedAt`. A mutation check that swaps the call to C10's predicate
  for a bare length test turns the last case red.
- `components/compounds/provider-model-picker.stories.tsx`, play: on a
  source with `hasFetchedList: false`, a value whose id the source
  doesn't list renders without the `⚠` tag, and a favourite there
  without the warning icon; the same value on a source with a fetched
  list renders `⚠ <modelId>` as today.

**Profiles tab.**

- `lib/ai/profile-health.test.ts`: each of the four problems, from a
  profile and providers built in the test; the order when two apply; no
  `key-missing` on OpenAI-compatible with an empty key; no problem for a
  model listed only as a custom id; no `model-not-in-catalog` for an
  unlisted id on a provider whose `cachedModels` is empty, with and
  without custom ids, nor on one whose cache holds only a probed entry
  and no `cachedAt` (R25, C10).
- `components/app-settings/profiles-panel-state.test.ts` (or beside the
  panel 7.4's folder holds):
  - a card's operation sets and removes exactly the changed keys;
  - Assignments produces one operation per changed row and none for an
    untouched one;
  - a draft row naming a deleted profile falls back to stored after the
    delete, and a row naming a profile gone otherwise is an invalid
    reason;
  - the `lore-mgmt` warning shows for a model whose override sets
    `toolCalling: false` over a detected `true`, and not for an absent
    flag or an override of `true` over a detected `false`;
  - duplicate names: `(copy)`, then `(copy 2)`.
- `components/app-settings/profiles-landing.test.ts`: `profileId` of an
  agent profile and of the narrative profile; `slot` with a live
  assignment, with none, and naming a deleted profile; `slot=narrative`;
  `slot=translation` and an unknown slot ignored; `profileId` winning
  over `slot`.
- `components/app-settings/settings-links.test.ts`: the `slot` and
  `profileId` builders give C6's two Profiles links, written as
  literals, which the shell's reader turns back into the same
  parameters.
- Profiles panel stories, play: the delete confirm names the agents the
  profile serves and stays open while pending; the reset dialog shows
  the no-defaults copy for an OpenAI-compatible default and the
  no-default-provider copy with none, and the seed-without-a-model line
  for a default provider whose fetched list (C10's predicate: `cachedAt`
  set and an entry flagged `listed`) lacks an
  entry's id but not for one whose cache is empty; `Reset to defaults`
  and Duplicate
  are disabled with their reasons on a dirty tab and a dirty card;
  `⋯ Rename` opens the card with its name field focused; Assignments
  shows the `classifier`, `suggestion`, `lore-mgmt` and `wizard-assist`
  rows and no `translation` or `retrieval` row; a landing story opens
  and scrolls to its card, and one to its row; new parameters handed to
  the mounted panel open their card without a remount.

**Defaults.**

- `lib/ai/provider-defaults.test.ts`, on the shipped entries (7.3's
  tests use a fixture table): no `openai-compatible` entry;
  every entry's model ids non-empty; every assignment names a profile in
  its own entry; every agent in `AGENT_IDS` assigned; profile names
  unique; each entry's defaults parse with `modelSettingsSchema`. Then,
  through 7.3's `buildProfileSeedOps`, one type's entry with literal
  expectations
  (the names `Narrative`, `Fast tasks`, `Heavy reasoning`, the
  developer's ids, `lore-mgmt` on `Heavy reasoning`); the same entry
  with an empty fetched list seeding every profile with its model as
  written (R25); and a fetched list lacking `claude-opus-5-5` seeding
  `Narrative` and `Heavy reasoning` without a model, `Fast tasks` keeping
  its id and `lore-mgmt` its assignment (every shipped entry reuses one
  id across two roles, so a list lacking only `Heavy reasoning`'s id
  can't be built from the table).

**Removals.**

- `rg -n "quickWireModel|setAssignments|upsertProfile|ProviderSetupForm|provider-setup-form" app components lib e2e scripts`
  prints nothing.

**Gates.** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
`pnpm compiler:check`, `pnpm lint:docs` and `pnpm test:run` pass.
`pnpm compiler:check` fails on a new bail-out in this slice's
components. There is no baseline edit to prove: 7.3 already removed
`provider-setup-form.tsx`'s entry from
`scripts/compiler-bailouts.baseline.json`.

**E2E.** `e2e/tests/app-settings-profiles.spec.ts`, on the seeded
dataset, three launches since their setups conflict:

- **Edit, wire and unset.** As `structured-force-on.spec.ts` sets up
  (embedder installed, the provider's endpoint on the mock), with the
  story's piggyback off (`setPiggybackMode`). On `Seed Classifier`,
  through the UI: reasoning `high`, timeout `5`, custom JSON
  `{"top_k": 40}`, then Save. The DB row holds the three. A turn with
  the classifier's call held (`holdNextStructured`): the first attempt
  times out, and a second classifier request reaches the mock and runs
  to a reply (Definition of done, Profiles). Both carry `top_k: 40` and
  the reasoning field 7.6's captured-request test pins for
  OpenAI-compatible; the narrative request carries neither.
  Then the timeout input and the custom JSON are cleared and saved: the
  row has neither key.
- **New, delete and a dirty Assignments draft.** A new
  `e2e/harness/seed.ts` helper adds an agent profile, `Doomed`, assigned
  to `suggestion`. In the UI: `+ New profile` writes a row with no
  `modelRef` before any Save, and `⋯ Duplicate` on `Seed Classifier`
  writes `Seed Classifier (copy)` with its settings. Then, none of it
  saved: the new profile renamed and a model picked on it, the
  `classifier` row set to it, and the `wizard-assist` row set to
  `Doomed`. Delete `Doomed`: the dialog names `suggestion`; after it,
  the row is gone and `suggestion` has no assignment in the DB. Save:
  the new profile's name and model and the `classifier` assignment
  land, `suggestion` stays unassigned, and `wizard-assist` still holds
  `Seed Classifier`.
- **Reset.** A seed helper adds a native provider of a type with an
  entry, as the default, its endpoint the closed one
  (`E2E_CLOSED_ENDPOINT`), so the launch refresh never leaves the machine
  and no list is stored, and R25 seeds the entry's ids as written, with
  no custom ids to add. Confirming
  `Reset Profiles`: the DB holds the three profiles by name with the
  entry's ids, written as literals in the spec, and the matrix by name.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
engine has landed: `ownerFieldsOf` reads 7c.5's `'lore-mgmt'` slot
value from `FIELD_SLOTS`, so it returns `closeConversation` and
`closeTools` for an agent profile and a `lore-mgmt` override and
neither for the narrative profile or any other override, and the
literal lists in `model-settings.test.ts` say so; and in
`model-settings-draft.test.ts` a stored close key survives `parseDraft`
untouched and is absent from both of `settingsPatch`'s lists, on an
owner that shows the keys (the form has no control for them until
7c.5's form task) and on one that doesn't. If [Slice
7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
or [Slice
7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
has landed, `lib/ai/index.ts` keeps their exports (`countPromptText`,
`countStructuredPrompt`, `promptEstimateOf`) beside `profileProblemsOf`.
If [Slice
7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
has landed: the registry keeps Memory and Composer as form tabs, with
`composer` in the rail after `memory`, and its test keeps 7c.9's
assertions beside Profiles as a form tab; `rehydrate-invariant.test.ts`
keeps one row per 7c.9 operation kind; and
`lib/actions/settings/index.ts` keeps 7c.9's exports while this slice
removes `setAssignments` and `quickWireModel` from it.

## Tests

- **Unit (vitest, `--project unit`):** the owner table, the form's
  draft helpers, the sources' `hasFetchedList`, the profile-health rule
  with R25's empty list, the panel's operation and warning rules, the
  landing resolver and the two link builders, the defaults' invariants
  and one type's seed. Each expectation is a literal, never read from
  the constant under test (the reserved keys included: the play names
  `max_tokens`, never 7.6's list), and each new assertion is
  mutation-checked.
- **Component (Storybook plays):** the Slider, the form, the picker's
  empty-list rule, the Profiles panel and its dialogs, at desktop and
  phone width.
- **E2E (Playwright, desktop):** the three launches above, asserting in
  the DB and on the mock's received bodies.
- **Manual:** the slot AVD after the dev-client rebuild (Slider, the
  form's Sheet picker, the accordion), and a desktop smoke of the
  Profiles tab through the `electron-app` MCP.

## Open questions

None open. Each question this doc carried was decided during the run;
the answers are in [Implementation notes](#implementation-notes).

## Implementation notes

Decided at planning (developer), unless a line says otherwise.

**The Slider.**

- **Web is a range input.** `components/ui/slider.web.tsx` renders
  `<input type="range">`; the native `slider.tsx` wraps
  `@react-native-community/slider` 5.1.2 and web never imports it. The
  package's web build has no focus, keyboard handling or `aria-value*`,
  so it fails the arrow-key acceptance check; the brief's "no usable web
  path" fallback applied. The install moved nothing else in the
  lockfile.
- **The phone input is 60 px.** _Provisional (coordinator, with
  Chromium measurements):_ at 54 px the placeholders clipped (`default`
  42.0 px, `no limit` 44.4 px against 40 px of room; `300 s` 34.3 px
  fits), and 60 px leaves 46 px, which fits both and five digits. The
  slot AVD under Roboto fits `32768`, `65536`, `128000` and all three
  placeholders at 60 px. Canon's Mobile expression and the wireframe say 60. These plays measure font metrics and CI installs no fonts;
  CI's Storybook job passed them on both PRs with the runner's default
  fonts, so CI's comment on skipped fonts was reworded and its triage
  item closed.
- **The native accessible value always carries a text.** The AVD showed
  that handing RN's `accessibilityValue` a null text clears the
  SeekBar's content description and never rebuilds it from the label,
  so a slider going from unset to set lost its accessible name until
  remount. `slider.tsx` always passes a text (the placeholder when
  unset, the value when set); keying the slider on its state would
  remount it mid-drag and break the gesture. A slider with neither a
  placeholder nor a value sends an empty text, which Android reads as
  "Label, "; no caller does that today.
- **Value 0 on native** returns the thumb to the start; verified on the
  AVD (type `0` after `1.5`).

**Temperature.**

- **D2: the range follows the drafted model's provider.** Maximum 1 on
  an `anthropic` provider (the dev `stub` runs on that adapter), 2
  elsewhere and with no model drafted. A stored value above it shows as
  stored with a cap hint and is never rewritten; typing above clamps on
  blur. OpenRouter's `anthropic/` ids keep 2: what OpenRouter does above
  1 is unverified.
- **D3: `temperatureSendOf` in `lib/ai`** answers `sent`, `dropped` or
  `dropped-while-reasoning` for a type, a model id and the sent level;
  the form disables the control with a note and keeps the stored value.
  It is an app-side table because the adapters' own tables are only in
  their unstable `/internal` subpaths (about 650 KB of second adapter
  copies), and a unit test checks it against both
  `@ai-sdk/anthropic` 4.0.113's and `@ai-sdk/openai` 4.0.128's tables,
  so an SDK bump that moves a row fails there. Production code never
  imports `/internal`. Callers pass the level the call sends: undefined
  under a false reasoning flag.

**Reasoning, structured output and custom JSON.**

- **D4 (reopened after the probe, decided B): a hedged note, shown
  under a stored `none` on any `reasoningIsEnforced` id.** The probe ran
  on NanoGPT on 2026-12-16: `qwen/qwen3.6-35b-a3b:thinking` reports 0
  reasoning tokens and no reasoning text under `none` against 706 tokens
  under `high`, so `none` turns it off, while `z-ai/glm-5.3:thinking`
  refuses `none` outright ("GLM 5.3 always thinks and does not support
  disabling reasoning.") and returns no text. Neither "this model always
  reasons" nor no note is true of both, so the note says some
  always-reasoning models refuse `none` and the call fails. It is a note
  only: the stored value stays, nothing blocks, and it shows for Qwen
  too. The probe keys came from the developer's key files, not slot 0's
  database.
- **D5: Google under `Native` is settled.** On `gemini-3.5-flash-lite`,
  2026-12-16, all five `force-on` schemas (periodic pass with places,
  wizard cast, fallback classifier with suggestions, chapter metadata,
  opening) returned 200 and parsed, after transient 503s; no 400. The
  `SENDS_STRICT_SCHEMA.google` fix was not needed and not made.
- **D6: Gemini's snake_case spellings are reserved on the wire.**
  Google's `RESERVED_CUSTOM_JSON_PATHS` row gains `system_instruction`,
  `tool_config`, `generationConfig.max_output_tokens` and
  `generation_config` whole _(ruling: no second config object is ever
  sent beside the adapter's `generationConfig`; users write the wire's
  camelCase, `generationConfig.topK`)_. The merge drops them and the
  form's warning names them through `droppedCustomJsonPaths`, so the
  form holds no rule of its own. Not covered, filed to triage: the app
  sends `safetySettings` on every Google call, and snake_case twins
  inside `generationConfig` (`top_p`, `thinking_config`,
  `response_json_schema`) still go out beside the adapter's camelCase.
- **Profile sections omit an unchanged key** from a patch's `set`
  (7.4's `providerDraftToPatch` rule), so no profile section sets a key
  to `undefined` and trips the dev collision count.

**The defaults (D7).**

- **Entries for `anthropic`, `openai`, `google`, `openrouter` and
  `nanogpt`; none for `nvidia-nim`** (several listed models 404 or hang
  on the developer's account), which takes the no-defaults path.
  Canon's matrix as final: `Narrative`, `Fast tasks` and `Heavy
reasoning`, every agent on `Fast tasks` but `lore-mgmt` on `Heavy
reasoning`; reasoning unset, `low`, `high`, everything else unset.
  Ids, in the order Narrative / Fast tasks / Heavy reasoning: anthropic
  `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-opus-5-5`; openai
  `gpt-6.2-sol` / `gpt-6-luna` / `gpt-6.2-sol`; google
  `gemini-pro-latest` / `gemini-flash-lite-latest` / `gemini-pro-latest`;
  openrouter `z-ai/glm-5.3` / `~deepseek/deepseek-flash-latest` /
  `~deepseek/deepseek-flash-latest`; nanogpt `z-ai/glm-5.3:thinking` /
  `deepseek/deepseek-v4-flash-latest` / `deepseek/deepseek-v4-flash-latest`.
- **How far the ids were checked.** Anthropic's and Google's were
  listed exactly by the live `/models` (14 and 44 ids). OpenAI's were
  checked against the SDK table only (no key). OpenRouter's and
  NanoGPT's came from their public lists at planning; a keyed NanoGPT
  catalog lists only the account's selection, so some users' defaults
  seed without a model, by design (C10).
- **Deviation: the partial-list seed test.** Every entry reuses one id
  across two roles, so "a list lacking only `Heavy reasoning`'s id" can't
  be built from shipped data; the test uses a list lacking
  `claude-opus-5-5` (Narrative and Heavy seed without a model, Fast tasks
  keeps its id).
- **A repeated name in an entry throws** in `buildProfileSeedOps`
  (`Narrative` included), as an unknown name does; names compare after
  trim and lowercase.
- **Reset's ids are `checkableModelIds`.** The reset dialog's
  seed-without-a-model line and `model-not-in-catalog` read the fetch's
  listed entries plus custom ids, and only with a fetched list, as
  `resetProfiles` does.

**Profiles tab.**

- **Dirty labels are per field** (`<profile name> profile <field>`, as
  `save-sessions.md` shows them; `profile` added at the slice review),
  one per Assignments row, as 7.4's provider sections have them; the
  brief's one label per card was dropped.
- **Names are unique among the names that get saved** _(ruling)_: each
  card checks its drafted name against every other profile under its
  drafted name (a held draft's, else the stored one), so two cards
  renamed to one name block Save and a swap saves. `+ New profile`
  checks stored names, since it writes at once.
- **Names are also unique at write time** _(developer, at CodeRabbit's
  review)_: `createProfile`, `duplicateProfile` and the profile patch
  commit refuse a clashing name inside their own batch (the in-batch
  guard of PR #800, trimmed and case-insensitive), so two concurrent
  writes can't both land one name; a swap in one commit still writes.
  The panel's pre-checks stay for the inline line; a write-time refusal
  shows as name-taken (New profile's dialog, a Duplicate toast, the
  card's fault for a rename Save). SQLite's `lower()` folds ASCII case
  only, so two names differing only in non-ASCII case can land from a
  stale view. _(Developer ruling:)_ both checks stay, the SQL's ASCII
  fold and the panel's Unicode one; the limit is documented and filed
  in triage.
- **The profile writers check the stored row, not the store.**
  _(Developer, at CodeRabbit's review:)_ `resetProfiles` refuses when
  the row's default provider (its id, type or checkable ids) differs
  from the store's view. _(Coordinator, applying that rule to
  CodeRabbit's later rounds:)_ Duplicate copies the saved source inside
  its batch; Delete takes the live agents its confirm named and refuses
  when the row's differ; Reset also refuses when the row's profiles
  aren't the ids its confirm counted. A refusal writes nothing and
  reloads the store; the dialog then shows the reloaded impact or copy
  with a line saying what changed _(slice review)_, and a delete whose
  profile the reload no longer holds closes as landed. A refusal whose
  store reload failed can't show its reason, so a Save reports it as a
  failure toast, a taken name with its own, and a dialog shows its
  failure line.
- **Departure: `AppSettingsStaleViewError`** _(worker, recorded, not a
  ruling)_. The developer's ruling named the stale-store or the
  stale-reference error for the reset's refusal. Neither fits: the
  stale-store error means the write landed (C2), and the reference
  error names ids no longer stored. The delete's and the reset's
  refusals throw `AppSettingsStaleViewError` instead, meaning nothing
  was written because the row moved on from the store's view; a reset
  whose default provider is no longer stored still throws the
  reference error.
- **Landings parse in the shell's reader.** `readSettingsLink` gains a
  `profiles` arm (`slot`, `profileId` winning), and
  `profilesLandingOf(request, config)` resolves the parsed request;
  panels never see raw parameters. `slot=narrative` lands by
  `kind === 'narrative'`.
- **`settingsSlotHref(slot)` takes `LiveAgentId | 'narrative'`.**
  `translation` and `retrieval` have no Assignments row and the landing
  ignores them, so the builder refuses them in the type. Carried
  forward: Slice 7.14's `Fix profile` is the caller this touches; see its
  open question,
  [`Fix profile` on a slot with no row](./14-story-overrides-fix-actions.md#open-questions).
- **The delete confirm names only the rows Assignments shows**, as
  `LIVE_AGENT_IDS`; an inert `translation` or `retrieval` assignment is
  unset silently. _Provisional (coordinator):_ its lines read the stored
  assignments. "Unsets the assignment of ..." names every row whose
  stored profile is this one, even one drafted elsewhere ("Your unsaved
  pick ... stays" says so); a draft-only row pointing at it gets its own
  line (the unsaved pick is dropped and the row goes back to its stored
  profile, or to No profile assigned). A kept pick reads awkwardly beside
  the first line ("shows No profile assigned until you pick another
  profile" and then "stays"): true of the stored state, left as is.
- **The reset says the narrative profile starts over**, with no model and
  no settings, as `data-model.md`'s no-defaults reset has it. It does
  not stay: 7.3's seed recreates it with a new id.
- **An error card's `open Providers` and the window line's `Set window`**
  go through the navigate-away guard; neither uses `router.setParams`.
- **A new profile's model reference is not checked** by the immediate
  writers (`+ New profile` passes none; a duplicate of a profile whose
  provider is gone shows `provider-missing`, as its source does): the
  commit's refusal guards a draft writing a reference back after a
  delete, a race neither writer has.
- **Capability icons through the override merge stay 7.14's** _(ruling,
  at CodeRabbit's finding on the picker)_: the picker's capability
  search reads the detected flags, as it did when it moved from Story
  Settings unchanged.

**Verification record.**

- **Storybook locally** ran under `taskset -c 0-5`, in four shards (all
  187 files green): the single-process run aborts partway on a many-core
  box with the signature of the triage entry on Chromium's
  `ERR_INSUFFICIENT_RESOURCES`, in a different unrelated file each time.
  _Provisional (coordinator):_ a repeat failure in a file this slice
  touches would have held the gate. CI's storybook job is the gate.
- **The AVD** (slot AVD, after the dev-client rebuild): dragging and
  typing move the thumb and the input; the phone picker opens as the
  tall Sheet (canon, `sheetSize: 'tall'`); the dirty label reads
  `1 unsaved change — Seed Narrative temperature`.
- **Desktop smoke** through the `electron-app` MCP, six checks: the tab
  renders, Save writes `temperature: 0.7`, `Set window` lands on
  Providers' window editor, create then delete, reset with the
  no-defaults copy, zero console errors.
- **E2E** (`app-settings-profiles.spec.ts`): the edit launch holds
  `per-turn-classifier-suggestions` rather than `force-on`, as an unnamed
  call is never held; the new and delete launch seeds settings on `Seed
Classifier` before Duplicate and picks a distinct custom id; the reset
  launch's default sits on the closed endpoint with no custom ids. Dialog
  lines resolve through the locale.
