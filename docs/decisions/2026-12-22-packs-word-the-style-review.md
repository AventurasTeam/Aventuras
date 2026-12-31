---
summary:
  'Pass the style review to narrator templates as data for the pack to word, and skip the review,
  without a request, for a story whose narrator prompts reference neither review variable.'
tags: [ai-providers]
scope: [src/lib/services/generation, src/lib/services/prompts/templates]
---

# Prompt packs word the style review, and a story whose prompts don't use it skips the review

## Context and Problem Statement

The narrator received the Style Reviewer's output as one pre-formatted `styleGuidance` string, so
its wording belonged to the application and no pack could change it. A pack that never placed the
string still had reviews run, paid for and stored, and nothing told the user they were wasted. How
should the review reach the narrator, and what happens to a story whose prompts don't use it?

## Considered Options

- A pre-formatted `styleGuidance` string (the status quo)
- Review data as template variables, worded by the pack
- For a story whose prompts don't use the review: fail its Style review step on each new turn
- For such a story: skip the step on each new turn
- For such a story: run no step at all, and rely on the Story Settings warning
- A per-story switch for the Style Reviewer

## Decision Outcome

Chosen options: "Review data as template variables, worded by the pack", because what the narrator
is told is the pack's to say, as for `narratorReinforcement` and `targetResponseLength`; and "skip
the step on each new turn", because the pack is chosen per story while the Style Reviewer is one
global switch, so a failure would stay red in a story whose user simply wants no style guidance,
with no way out short of turning reviews off everywhere.

- **Variables.** `styleReviewEntries` (how many entries the review read), `stylePatterns` (a list of
  `phrase`, `frequency`, `severity`, `issue`, `fix`, `alternatives`, most repeated first) and
  `styleAssessment`. The shipped narrator templates word them in a `<style_guidance>` block, shown
  when the review has patterns or an assessment.
- **The check.** A story uses the review when its narrator template's user part, or its effective
  system prompt (the custom one if set, else the template's system part), references `stylePatterns`
  or `styleAssessment`. Only a reference Liquid would evaluate counts (`templateReferences.ts`).
- **Once per turn.** ActionInput reads the switch and runs the check once, before the narrator call,
  and the narrator, the recorded status and the after-turn step all follow that one result. Settings
  stay editable during a turn, so a later read could disagree with the narrator's. The narrator
  still renders the template as it stands when the narrative phase runs, so a pack edit saved during
  retrieval can leave that one turn's review and its recorded status following the check, not the
  rendered template; the next turn checks again.
- **A story that doesn't use it.** The narrator is passed no review, even a stored one. On each new
  turn the Style review step ends as skipped, with the reason Story Settings shows, before any
  request is made, and nothing is stored. Regenerate and retry add no step.
- **Story Settings.** Its Style Review section shows whether the reviewer is off, which narrator
  template lacks the block and which part to change, or the review interval. It disables nothing,
  since the switch is global.
- **The record.** Each narration stores `styleReviewUsed`: `applied` with the review's id, `none`,
  `off` or `unused`. The Narrative Context window shows the review from that record, without reading
  the prompts; a narration with no record reads as not recorded. Import points `applied` at the
  imported copy of the review.

### Consequences

- Good, because a pack can reword, reorder or drop the guidance, and a pack without it costs no
  review requests.
- Good, because the Narrative Context window shows what the narrator was actually given, even after
  the pack or the switch changes.
- Bad, because packs written before this change lose the guidance until updated: their narrator
  templates reference neither variable, so their stories skip the review.
- Bad, because a skipped step is easier to miss than a failed one: an unintended mismatch shows only
  as a struck-through step and the Story Settings warning.

## More Information

- **Failing the step** was rejected for the stuck-red reason above. **No step at all** was rejected
  because the user would see no sign that reviews stopped running in that story.
- **A per-story switch** would give such a story a one-click fix without touching the pack. It is
  not built yet.
- The reviews themselves are stored and chosen as in
  [style-reviews-live-on-entries](2026-12-04-style-reviews-live-on-entries.md).
