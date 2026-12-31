# Story language replaces display translation in v1

Milestone 8 was to build display translation: the story stays English,
every AI-facing layer reads English, and the user reads translated copies
from the `translations` table. That design is parked until users ask for
it. v1 ships a **story language** instead: one setting per story, turned
into a prompt instruction, so the model writes the story itself in that
language.

## Decisions

Settled with the developer on 2026-12-31:

- Display translation is parked, and story language replaces it.
- The model following the instruction is accepted as good enough.
- The shipped `translations` storage stays, unused. The placeholders that
  exist only for the parked pipeline are removed.

Proposed here, for approval with this doc:

1. **Everything the model writes for the reader is in the story's
   language:** prose, names, descriptions, conditions, lore, threads,
   happenings, chapter titles and summaries, keywords, chips, and the
   wizard's suggestions. Tags, attribute names, JSON keys, ids, handles
   and fixed values (`top`, `top-level`, `face`, `active`) stay English,
   since code matches them.
2. **The value is a language name, typed or picked.**
   `stories.settings.storyLanguage: string | null`, one line, at most 60
   characters. The field is an `Autocomplete` over common languages that
   also takes any other text, so "Brazilian Portuguese" works without a
   list to maintain. `null` means English; a blank or "English" stores
   `null`.
3. **It can change mid-story.** New text follows the new language and
   stored text stays as it is. It joins the flagged fields, so a save
   asks first once the story has a turn.
4. **It is set in three places:** the wizard's Step 1, since the wizard
   writes the cast and the opening before the story exists; Story
   Settings · Generation; and App Settings · Story Defaults · Composer,
   for the default new stories copy.
5. **English stories are unchanged:** with `null` the instruction renders
   nothing, and their prompts keep today's bytes.

Rejected: a fixed list of language codes (the prompt needs a name, and a
list leaves out dialects); prose alone in the story's language with world
data in English (World, Plot and the chips would then mix languages, and
retrieval would compare across them).

## The instruction

One macro, `macro_story_language`, reads the language and renders the
rule. It ends the system half of every template that writes text for the
reader. The wizard's templates have no system half, so it ends their one
half. Per-story text keeps the system half's bytes stable from call to
call.

The rule was probed on Gemma 26B, the capability floor, with the real
per-turn and periodic-classifier templates and the real parsers
(Spanish, Japanese and Russian; thinking off; single small samples):

| Check                                        | Result                                 |
| -------------------------------------------- | -------------------------------------- |
| Prose with no rule, story in the language    | 3 of 3 English, one run a language     |
| Prose with the rule                          | 17 of 17 in the language               |
| Chips, rule in the system half alone         | 9 of 9 runs in the language            |
| Chips, with a reminder closing the user half | 2 of 8 runs fell back to English       |
| Chip category refs                           | all valid                              |
| Classifier replies                           | 3 of 3 parsed, no malformed entries    |
| Turns with a state field that didn't parse   | 8 of 17; 0 of 3 in the English control |

So the rule is needed, and it goes in the system half with no reminder.

The last row is the weak spot. The model misshapes a tag (`<transfer>`
for `<item>`) more often in Japanese (6 of 10) and Russian (2 of 3) than
in Spanish (0 of 4) or English. The fallback classifier already runs when
a state field fails, and `piggybackMode` is `off` by default, so the
default path uses the JSON call, untested here. The slice measures both
paths with more runs before it settles the wording.

Involvement roles ("actor", "site") stayed English in every classifier
run. The rule should name them.

## Where code assumed English

**Memory search.** MiniLM, the fallback embedder, is English-only in
practice. Eight facts, eight paraphrased questions, does the right fact
rank first:

| Language | Right fact first | Unrelated facts' mean cosine |
| -------- | ---------------- | ---------------------------- |
| English  | 7 of 8           | 0.10                         |
| Spanish  | 2 of 8           | 0.48                         |
| Japanese | 2 of 8           | 0.51                         |
| Russian  | 0 of 8           | 0.61                         |

Chance is 1 of 8, so semantic recall is close to random. Keyword matching
on names still works. The raised cosines also cross the classifier's 0.5
flag threshold, so same-named items get more duplicate flags; a row is
absorbed only on an exact name match, so distinct names never merge.

The language field therefore shows a warning while the story's language
isn't English and its embedder is a catalog model tagged `english`:
"MiniLM only understands English, so memory search will mostly miss in
Spanish. Use a multilingual model such as EmbeddingGemma." It links to
the embedder. It warns and doesn't block. A model outside the catalog
gets no warning, since nothing records its languages. EmbeddingGemma's
quality wasn't measured.

**Do / Say / Think.** `lib/composer-wrap` builds English sentences
(`"Hola" I said.`) and conjugates English verbs. The modes are off for a
story whose language isn't English: the composer has no mode picker, and
the Story Settings toggle is disabled with the reason. Wrap POV stays
live while suggestions are on, since it sets the chips' person. A
language naming English ("British English") counts as English here and
for the embedder warning.

**Stackable keys.** Canon calls them lowercase English. They follow the
story's language instead. The plural fold only joins a key to a singular
some record holds, so in other languages it mostly does nothing. After a
mid-story change `gold` and `oro` can sit side by side.

**Unchanged.** Prompt scaffolding and genre and tone presets stay
English. Default suggestion category labels are app data in English, and
the user can rename them. The token estimate already drifts by language
([`parked.md → Calibrating the token estimate per model`](../parked.md#calibrating-the-token-estimate-per-model)).

## What is removed and what stays

Removed, by the M8 slice:

- the `user-action-translation` and `suggestion-translation` phases, both
  no-ops today
- the `translation-retry` kind in the concurrency policies, the turn
  capture summary and the run labels
- `stories.settings.translation`, replaced by `storyLanguage`
- the `translation` agent in the registry, assignments and overrides
- the `translation` log subsystem and the unused locale keys

A migration drops the stored `translation` settings, assignments and
overrides, and backfills `storyLanguage` as `null`.

Kept: the `translations` table, its three actions, its store, its delete
cascades, its part in undo, branch copies and story deletes, its history
labels, and the merge dialog's dropped-rows count.

## Adversarial pass

- **Load-bearing assumption:** the model obeys the rule. Verified on the
  weakest supported model for prose, chips and classifier text. Not
  tested: the chapter close's tool calls, the wizard, and the fallback
  classifier. A hosted model wasn't tried.
- **Coming back later is not additive.** The parked design treats English
  as the fixed source. Stories written under this one have another
  source, so the parked entry says "translate from the story's language".
- **0.x users lose something.** 0.x keeps English text and shows a
  translation, so users moving to v2 may be the first to ask for it.
- **Mid-story change.** Names, keywords and summaries stay in the old
  language, so keyword matches on translated names miss. The confirm says
  stored text isn't rewritten.
- **Undo.** Settings aren't delta-logged, so undo never reaches the
  language, as with the other settings.
- **A run in flight** should read the language from its settings
  snapshot, so a change applies from the next run. Not checked in code;
  the slice confirms it.
- **Export.** `storyLanguage` travels in `stories.settings`.

## Integration plan

Canon describes v1, so the translation design leaves it and its
essentials move to one `parked.md` entry, which names commit `502fa5200`
for the full text.

- **`architecture.md`:** `Translation as a pipeline concern` becomes
  `Story language`; its seven subsections go. The variable registry, the
  context groups table and the intermediates list lose translation.
- **`data-model.md`:** `settings.translation` becomes `storyLanguage`;
  `models.translation` goes. `Translation` keeps its shape and says no v1
  writer exists. `Translation targets` drops the English rule for
  stackable keys. The chip-cache lines go.
- **`generation-pipeline.md`, `memory/classifier.md`,
  `memory/chapter-close.md`, `observability.md`:** `translation-retry`
  and both phases go. The close loses step 9, and a summary regeneration
  has one phase.
- **`memory/retrieval.md`, `memory/model-management.md`:** MiniLM's limit
  and the warning.
- **`ui/principles.md`:** the per-turn and regeneration phase lists, the
  settings scopes, and Composer mode's language gate.
- **Screens:** `story-settings.md` and `app-settings.md` lose the
  Translation tab and gain the field; `wizard.md` gains it on Step 1;
  `reader-composer.md` loses the two chip-translation cases and gains the
  gate; `diagnostics.md` loses the retry. Patterns: `toast.md` and
  `entity.md`.
- **Wireframes:** `story-settings.html`, `app-settings.html`,
  `wizard.html`.
- **`roadmap.md`:** M8 becomes "Vault parent shell + story language".
  M8.1 is story language and M8.3 keeps its number, since shipped docs
  cite it. M8.2 and M8.4 go. The translation notes under M8.1 and M8.2
  move to the parked entry.
- **Milestone 7c (not built yet):** `milestone.md` and slices 7c.1, 7c.7
  and 7c.9 stop pointing at M8 for translation. 7c.7's policy drops
  `translation-retry`. Shipped milestones' docs keep their text; only
  anchors that break are retargeted.

**Renames:** `architecture.md#translation-as-a-pipeline-concern` to
`#story-language`; `roadmap.md#m8--translation--vault-parent-shell` to
`#m8--vault-parent-shell--story-language`. Links to the removed
subsections go to the parked entry.

**Patterns adopted:** none new; `Autocomplete` gains three uses.

**Parked entries resolved:** `User-controllable narrative language`.

**Parked entries merged into the new `Display translation` entry:**
Translation Wizard (today listed as confirmed for after v1, so this
demotes it), outage-mode fallback, the translation-miss table,
translation-aware search, and the split toggle for suggestions.

**Parked entries introduced:** `Display translation`; `Composer modes in
other languages`.
