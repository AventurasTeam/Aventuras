# Milestone 7 canon batch

Lands the twenty-six rulings Milestone 7's promotion made
([Milestone 7 → Open questions](../implementation/milestones/07-providers-app-settings-onboarding/milestone.md#open-questions),
"Canon batch") in canon, with Milestone 7c's R1
([Milestone 7c → Open questions](../implementation/milestones/07c-story-settings-memory-engine/milestone.md#open-questions)),
which extends R4 and edits the same three foundation docs.

The batch runs as six clusters, grouped by the docs they edit, one
commit each. Each ruling's contract text (C1 to C10) is checked against
canon and `lib/` before it lands, since the milestone marks much of it
unaudited.

| Order | Cluster                             | Rulings                                    |
| ----- | ----------------------------------- | ------------------------------------------ |
| 1     | C — save scope                      | R4, Milestone 7c's R1                      |
| 2     | A — wire layer and providers        | R1, R7, R16, R18, R19; R9 and R10's parked |
| 3     | B — model settings and the pipeline | R2, R3, R8, R26                            |
| 4     | D — a run's settings and leaving    | R5                                         |
| 5     | E — App Settings screen             | R9 to R13, R15, R17, R20 to R25            |
| 6     | F — onboarding                      | R6, R8's seeding, R11, R14, R22            |

## Cluster C — save scope

### Design

**Settings surfaces save per tab.** Story Settings and App Settings
stop treating the whole surface as one session. One tab can be dirty at
a time, and a save commits the shown tab's fields only, so a save never
writes a field on a tab the user isn't looking at, and the phone needs
no bar on the tab list.

- **Every tab change while dirty raises the navigate-away guard:** a
  rail press, the phone's back to the tab list, a breadcrumb's settings
  segment, a status-pill jump, and a link that arrives while the screen
  is open (a reader fix link to `tab=profiles`, say). The guard is the
  standard Save, Discard or Cancel; the change runs once the session is
  clean.
- **A tab is a form tab or an instant tab.** A form tab rides the
  session. An instant tab's controls write at once and it never shows a
  bar.
- **A form tab may hold write-at-once controls.** They write at once
  and never count toward the bar: on Providers and Profiles, adding,
  deleting behind a confirm, favourites, custom model ids, the window
  and Matryoshka popovers, refresh, `Test`, `Set as default` and reset;
  Memory's embedder card; Story Settings' Embedder block, which canon
  already places outside the session.
- **A section reads stored values for what another tab owns.** With
  one tab dirty that is what the other tabs' drafts hold anyway.

**App Settings' tabs.** Form tabs: Providers, Profiles, Memory,
Composer. Instant tabs: Embedding models, Appearance, Language, Data,
About, Diagnostics. Memory and Composer as form tabs is Milestone 7c's
C4 and R6; canon states the v1 end state, not Milestone 7's interim
one, where those two are instant until Slice 7c.9. Two App
Settings-specific rules from Milestone 7's C3:

- **A draft that names a provider or profile no longer stored is
  invalid**, so a save can't write the reference back. Deleting a
  provider discards its card's draft.
- **A card's refresh waits for a save** while its key, endpoint or
  custom headers are dirty: refresh fetches with stored values, `Test`
  with the typed ones.

**Phone.** The bar sits on the tab's own pane, at its bottom edge, and
the collapse to the tab list is guarded, as World's and Plot's per-row
sessions already are. The bar's keyboard rules are unchanged. A reflow
into the phone tier while a tab is dirty (a Fold folded, a window
narrowed) shows that tab's pane, not the list, so a dirty tab never
sits behind the list with no bar.

**Story Settings' Save session paragraph** also loses "under one
`action_id`": `save-sessions.md` already says settings saves are direct
writes with no delta.

**Out of this cluster.** The rails' contents (R12 and Milestone 7c's
rail change) land in cluster E, so App Settings' Mobile expression
keeps its stale tab list until then. Story Settings' Retrieval budgets
text reads other tabs' drafts; under per-tab saves those equal the
stored values, so it is redundant, not wrong, and 7c.8's PR rewrites it
as Milestone 7c's R1 says. The lead writing at once is Milestone 7c's
R2, not in this batch.

### Adversarial notes

- **Load-bearing:** every tab-change path goes through the guard. A
  path that bypasses it leaves two tabs dirty. The canon text names the
  paths and says "every tab change", so a new path inherits the rule.
- **The definitional-change modal** stacks one bullet per dirty flagged
  field. Every flagged field left after the Pack tab's removal is on
  Generation, so the stacking still holds.
- **Generation's draft-`mode` reads** (the composer gates,
  `Reset to mode defaults`) are same-tab reads.
- **Inbound references** to the two foundation sections were read; none
  but those edited here describe a surface-wide session. No heading
  renames.

### Integration plan

**Canonical files:**

- `docs/ui/patterns/save-sessions.md`
  - Session semantics: the "Tab switching is within session" bullet
    becomes the per-tab rule, the form and instant tab kinds, and the
    write-at-once controls.
  - Save bar → Visual → Positioning: the phone clause about a
    surface-wide session's bar goes; every session's bar sits on its
    own pane and the collapse is guarded.
  - Where applied: Story Settings and App Settings read "one session
    per tab".
- `docs/ui/foundations/mobile/collapse.md` → Two-pane navigation
  surfaces: the guard bullet covers Settings as World and Plot; a
  bullet for the dirty reflow.
- `docs/ui/foundations/mobile/touch.md` → Save bar on phone: the first
  bullet's surface-wide clause goes.
- `docs/ui/screens/story-settings/story-settings.md`
  - Save session: the boundary is the shown tab; one write, no
    `action_id`.
  - Mobile expression: the lifted save-bar bullet becomes the per-tab
    bar with a guarded collapse.
- `docs/ui/screens/app-settings/app-settings.md` → Save session: per
  tab, the form and instant tab lists, the stale-reference and refresh
  rules.

**Wireframes:**

- `story-settings.html`: the phone list state hides the pane, bar
  included; the lift comment goes.
- `app-settings.html`: the same, and the `dirty` toggle shows the bar
  on form tabs only.

**Renames:** none. **Patterns adopted on a new surface:** none.
**Followups resolved:** none whole; the Milestone 7 canon-batch item
stays until the last cluster lands. **Followups introduced:** none.
**Intentional repeated prose:** the App Settings form and instant tab
lists appear only in `app-settings.md`; the pattern doc names the kinds
without listing tabs.

**Drift-pass additions (applied):** the World and Plot wireframes lose
the same phone list-state lift; `touch.md`'s section intro no longer
argues for it; Story Settings says every tab is a form tab; the lore
cap rides Memory's session; the guard's "Selection change" category
names a settings tab switch; both wireframes mark one tab dirty, not
the surface; `calendars.md` stops saying the bar hides under the
keyboard; both followups entries say what has landed. The two Save
session paragraphs were trimmed to what differs from the pattern.
