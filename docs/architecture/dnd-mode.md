# DnD mode (POC)

Light 5e rules on top of adventure mode: an adjudicator model decides whether an action needs a roll,
code rolls it, and the narrator is told the outcome. The code is under `src/lib/services/rules/`.
This is a proof of concept on `poc/dnd-mode` ([issue 95](https://github.com/AventurasTeam/Aventuras/issues/95));
the plan it follows is summarised under [Status](#status).

## Why a flag on adventure, not a third mode

`StoryMode` is checked in about 75 places, almost all as `=== 'creative-writing'` against everything
else, so a third value would fall through to adventure in some places and to creative writing in
others. DnD is a per-story setting on an adventure story instead, and touches only the places where
rules appear.

## Why the stats are not runtime variables

Runtime variables (`032_runtime_variables.sql`) are defined per prompt pack, and the classifier tracks
every variable its pack defines. HP added to a pack would be tracked in every story that uses it.
Rules data is per character instead, at `character.metadata.dnd`. Character metadata already has
everything stored state needs here: copy-on-write branches, State Tracking's field diffs, retry
backups, `.avt` export and sync. So the rules need no table and no migration.

## Host and modules

Every rule is a **module**, and the **host** is the only code that knows how modules combine. The app
calls the host through `services/rules/index.ts` and never imports a module.

```text
services/rules/
  index.ts            the public API
  host/               registry, composition, dice; no game rules
  modules/
    index.ts          RULES_MODULES: the one list a module is added to or removed from
    core/             abilities, skills, HP, AC, the check and save kinds, damage and heal
```

A module is a `defineModule({ … })` object (`host/module.ts`). Every hook is optional:

| Hook                       | What it contributes                                                           |
| -------------------------- | ----------------------------------------------------------------------------- |
| `state`                    | its slice of a character, a zod schema and an `init` for new characters       |
| `grants`                   | what it hands other modules at creation: an ability bonus, a hit die, a skill |
| `adjudication`             | extra fields the adjudicator may fill, and guidance for its prompt            |
| `prepare`                  | rules to stand in for a target that has none, for this roll                   |
| `rollModifiers`            | advantage, disadvantage, bonuses, rerolls, natural crits                      |
| `resolvers`                | the check kinds it owns, each with a params schema and a resolver             |
| `effects`                  | the effect types it owns, each planned at roll time and applied after         |
| `onTimePassed`             | changes to its slice as story time passes, and events it raises               |
| `on`                       | how it responds to an event, e.g. a rest                                      |
| `narrator.stats` / `check` | its part of the stats line and of the `[CHECK]` block                         |

### The rules that keep modules independent

- **A module writes only its own slice.** Hooks return the module's new state, and the host puts it
  in place. A module may read any enabled module's slice through `read`.
- **Vocabulary is declared, not listed.** Check kinds, effect types, grants, events and creation
  choices are interfaces in `host/types.ts` that modules extend by declaration merging. A kind is a
  literal union member without the host naming it, and the host's code compiles with any set.
- **The registry refuses an inconsistent set** (`validateModules`): an unknown or repeated id, a
  missing `requires`, a dependency loop, two modules claiming one kind or effect type, a field the
  host reserves, or one adjudicator field declared with two different schemas. Modules share a field
  only by sharing the schema object, which is why `core` exports `abilityField` and `dcField`.
- **Order comes from `requires`.** Modules run in dependency order, whatever order they are listed
  in. Creation collects every module's grants before any module initialises, so one module can give
  another something whichever comes first.
- **A switched-off module's data stays.** Its slice is carried through every write untouched, so
  turning the module back on restores it. An effect whose module has gone is skipped, and the skip is
  reported.
- **Any subset must work.** `modules/subsets.test.ts` builds every valid subset of `RULES_MODULES` and
  plays a turn through each. A module that breaks when another is removed fails there.

### Writing a module

1. Add a folder under `modules/`. Declare its state and any kinds, effects, grants or events in a
   `declare module '../../host/types'` block.
2. Export a `defineModule({ … })`, with `requires` listing every module whose slice it reads or
   whose vocabulary it uses.
3. Add it to `RULES_MODULES`. The subset test now covers it with and without every other module.
4. Test its hooks in its own folder against a ruleset of it and what it requires.

## One turn

1. **Adjudicate.** The adjudicator's output schema is composed from the enabled modules
   (`adjudicationSchema`). It is flat, with every module field optional, because structured output
   handles that more reliably than a union per kind. Each resolver and effect re-parses its own part.
2. **Resolve** (`resolveAdjudication`). The host finds the target by name, runs `prepare`, collects
   roll modifiers, calls the kind's resolver, keeps the effects that follow the outcome, and rolls
   their dice. The result is a `CheckRecord`. Nothing is written.
3. **Narrate.** `formatCheck` turns the record into the `[CHECK]` block, with a closing instruction
   not to soften a failure.
4. **Apply** (`applyTurn`), after narration. Effects first, then each module's `onTimePassed`, then the
   events those raised. The result lists only the characters whose rules data changed.

### Why the roll is stored and the effects wait

Stop does not rewind, so nothing writes world state before the narration
([the generation lease](overview.md#the-generation-lease)). The roll is recorded on the **action
entry**, which already exists, and its effects are applied with classification, inside its
snapshot and diff, so State Tracking undoes them with the turn.

Effects carry their rolled amounts in the record, so applying it again gives the same result.
Regenerate, retry and generate-from-action reuse the stored record. Only an explicit reroll rolls
again, because otherwise regenerating would be a free second chance at every failed roll.

### The adjudication phase

`AdjudicationPhase` runs between pre-generation and the narrative, alongside retrieval
(`mergeGenerators`), so its model call costs no wall time unless it is the slower of the two. It runs
on the `actionAdjudicator` service, which defaults to the `classification` profile because the
judgement is short and structured. It makes no call when:

- the story has no rules, or is creative writing;
- the action already carries a check (every replay), or the player chose **No roll**, which is
  stored as `checkDeclined` so replays keep to it;
- the input is a thought or story direction and the player did not ask for a roll;
- the protagonist has no sheet;
- a tagged action choice settles the check itself. A tag that does not resolve falls back to the
  adjudicator.

A failed or unusable answer means no roll, recorded as a failed **Roll** step; it never fails the
turn. The pipeline hands the narrator a copy of the action entry with the check on it, and
`NarrativeService` builds the check section from the entry and the story's ruleset, so a replay
needs no plumbing: the stored check is already on the entry.

How each replay keeps or drops the roll:

| Path                        | Roll                                                                     |
| --------------------------- | ------------------------------------------------------------------------ |
| Regenerate                  | kept: the action entry, and its check, survive                           |
| Generate a response / Retry | kept, for the same reason                                                |
| Retry the last message      | kept: the rewind deletes the entry, so the handler copies the check over |
| **Roll again** (narration)  | dropped, then rolled afresh                                              |
| Editing the action's text   | dropped: `updateEntry` clears it, since it is now a different action     |

With State Tracking off, a plain regenerate cannot undo the first application of a check's effects.
`checkApplied` on the action entry marks that they landed, and `applyRulesTurn` then skips them, so
damage is not dealt twice. **Roll again** with tracking off warns that the earlier roll's effects
stand.

### Dice

`host/dice.ts` owns all rolling, because only the host interprets `RollMod`. Advantage and
disadvantage cancel whatever their counts. Natural 20 and 1 count as crits only when a module adds
the `natural-crits` modifier, so the `crits` module can be switched off. Every roll takes an injected
`Rng`; tests use `d20Faces` and `seededRng` from `host/testing.ts` and `host/dice.ts`.

### Story time

`onTimePassed` gets the in-story minutes the turn covered, from the narration's
`timeStart`/`timeEnd`. Classification moves the clock only in steps of none, 15 minutes, 2 hours or
1 day ([story time](story-time.md)), so a rule keyed to time passing should be phrased in those
steps. A long rest of 8 hours happens only on a "1 day" turn.

## Where the rules meet the app

Each place is one call into `services/rules/index.ts`; none of them names a module.

| Place                                            | What it does                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `StorySettings.rules`                            | `{ system, modules }`. `storyRuleset` drops ids no longer shipped, then what needed them     |
| `story.ruleset`                                  | derived from the open story; null for a story without rules or a creative-writing one        |
| `story.applyClassificationResult`                | `applyRulesTurn`: the turn's check and minutes, applied before State Tracking diffs the turn |
| `story.setStoryRules` / `setRulesModules`        | gives the protagonist a sheet, and fills in slices a newly enabled module adds               |
| `story.createStoryFromWizard`                    | writes the wizard's `protagonistRules` into the protagonist's metadata                       |
| `WorldStateInjector` (`characterStats`)          | a `Stats:` detail on each character with rules data, protagonist and NPCs alike              |
| `components/rules/registry.ts`                   | `MODULE_UI`: each module's sheet section and creation step, by id                            |
| `RulesSheet` / `RulesCreation` / `RulesSettings` | the character panel's sheet, the wizard's sheet step, the story settings checklist           |

Minutes are measured off the story clock either side of the classifier's time progression, so they
are exactly what the turn added. A retry snapshot now keeps each character's `metadata`, so a retry
after a restart with State Tracking off undoes rules changes too (and runtime variables with them).

## Prompt packs

`action-adjudicator` is a new template and is backfilled into every pack. The **Action Choices**
User part gained `{{ checkGuidance }}` at its end, which asks for a `check` on risky choices in a
story with rules. A pack whose template was edited before this does not get it; its choices then
carry no tag and the adjudicator decides alone, so the step is optional. When this branch becomes a
PR, its description needs the `## Updating your prompt pack` section for it.

## Status

| Slice                                                                                       | State       |
| ------------------------------------------------------------------------------------------- | ----------- |
| Host and `core`: contract, registry, composition, resolve, apply, dice, subset test         | done        |
| Seams: the story flag, sheet and creation UI, stats line, effects applied with the world    | done        |
| Adjudicator service, phase and `[CHECK]` in the narrator prompt; check reuse and reroll     | done        |
| Modules: advantage, crits, races, classes, features, conditions, rests, NPC blocks, attacks | not started |
| UI modules: dice animation, roll log                                                        | not started |
| Evaluation of the adjudicator, written up in `docs/explorations/`                           | not started |

An NPC's HP and AC are `core` state, the same as the player's, so damage has one owner. The planned
`npc-blocks` module only creates that state on demand and adds an attack bonus.
