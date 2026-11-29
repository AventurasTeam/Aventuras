import type { PromptTemplate } from '../types'

const actionAdjudicatorTemplate: PromptTemplate = {
  id: 'action-adjudicator',
  name: 'Action Adjudicator',
  category: 'service',
  description:
    'Decides whether a player action in a D&D-lite story needs a dice roll, and which one',
  content: `You are the rules referee for a tabletop-style adventure. The player has just declared what their character does. Decide whether the outcome should be settled by a dice roll, and if so, which roll and how hard it is. You do not narrate; the dice and the narrator take it from here.

{{ rulesGuidance }}

Judge by the fiction:
- Uncertain and consequential: call for a roll.
- Trivial, certain, or purely conversational with nothing at stake: no roll.
- Impossible: no roll; say why in the reason.
Set the DC from how hard the task is in this situation, not from the character's stats.`,
  userContent: `## The player's character
{{ protagonistName }}{% if protagonistStats != blank %}: {{ protagonistStats }}{% endif %}
{% if sceneCharacters != blank %}
## Others in the scene
{{ sceneCharacters }}
{% endif %}
## Recent story
{{ recentContext }}

## The player's action
{{ userAction }}
{% if mustRoll %}
The player has asked for a roll: set needsCheck to true and choose the check that fits best.
{% endif %}`,
}

export const rulesTemplates: PromptTemplate[] = [actionAdjudicatorTemplate]
