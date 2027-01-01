import { describe, expect, it, vi } from 'vitest'

import { lore } from '@/lib/db'
import {
  TEMPLATE_IDS,
  variableNamesForTemplate,
  type renderTemplate,
  type TemplateId,
} from '@/lib/prompts'

import {
  promptContextFor as awarenessContextFor,
  seedAwarenessWorld,
} from './__tests__/close-awareness-fixture'
import { happeningsContextFor, seedStartRows, taskContextFor } from './__tests__/task-context'
import { awarenessTask } from './close-awareness'
import { happeningsTask } from './happenings'
import { identityTask } from './identity'
import { lifecycleTask } from './lifecycle'
import { loreTask } from './lore'
import type { CloseTaskDef, TaskPromptContext } from './task'
import { threadsTask } from './threads'
import { upkeepTask } from './upkeep'
import { openCloseFixture, type CloseFixture } from '../__tests__/close-fixture'

type Rendered = { id: TemplateId; keys: string[] }

const { rendered } = vi.hoisted(() => ({ rendered: [] as Rendered[] }))

// The real render, recording each call's template and the keys its context holds.
vi.mock('@/lib/prompts', async (importOriginal) => {
  const actual = await importOriginal<{ renderTemplate: typeof renderTemplate }>()
  return {
    ...actual,
    renderTemplate: (id: TemplateId, context: Record<string, unknown>) => {
      rendered.push({ id, keys: Object.keys(context).sort() })
      return actual.renderTemplate(id, context)
    },
  }
})

const entryOf = (id: TemplateId): Rendered => ({
  id,
  keys: [...variableNamesForTemplate(id)].sort(),
})

/** What `def` renders from its own start. Throws when the start has nothing to show. */
async function rendersOf(def: CloseTaskDef, ctx: TaskPromptContext): Promise<Rendered[]> {
  const start = await def.start(ctx)
  if (start === null) throw new Error(`${def.task} had nothing to show, so it rendered nothing`)
  rendered.length = 0
  def.render(start, { ...ctx, writesSoFar: '' })
  return [...rendered]
}

type Case = { name: string; def: CloseTaskDef; templateId: TemplateId }

const PROSE_TASKS: readonly Case[] = [
  { name: 'Lore', def: loreTask, templateId: TEMPLATE_IDS.closeLore },
  { name: 'Identity', def: identityTask, templateId: TEMPLATE_IDS.closeIdentity },
  { name: 'Threads', def: threadsTask, templateId: TEMPLATE_IDS.closeThreads },
  { name: 'Upkeep', def: upkeepTask, templateId: TEMPLATE_IDS.closeUpkeep },
  { name: 'Lifecycle', def: lifecycleTask, templateId: TEMPLATE_IDS.closeLifecycle },
]

type ContextOf = (fx: CloseFixture) => Promise<TaskPromptContext>

const ROW_TASKS: readonly (Case & { contextOf: ContextOf })[] = [
  {
    name: 'Happenings',
    def: happeningsTask,
    templateId: TEMPLATE_IDS.closeHappenings,
    contextOf: happeningsContextFor,
  },
  {
    name: 'Awareness',
    def: awarenessTask,
    templateId: TEMPLATE_IDS.closeAwareness,
    contextOf: async (fx) => {
      await seedAwarenessWorld(fx)
      return awarenessContextFor(fx)
    },
  },
]

// Comparing whole captures also fails a mock that didn't apply, which would record nothing.
describe("the close tasks' renders hold exactly their entries' keys", () => {
  // A template with no case here has nothing to hold its entry to what its render passes.
  it('has a case for every close template', () => {
    const covered = [...PROSE_TASKS, ...ROW_TASKS].map(({ templateId }) => templateId)
    const close = Object.values(TEMPLATE_IDS).filter((id) => id.startsWith('tmpl_close_'))
    expect(covered.sort()).toEqual(close.sort())
  })

  // renderClosePrompt renders twice: the prompt, then its turns blanked to prime the count.
  it.each(PROSE_TASKS)('$name, its prose render and its blank one', async ({ def, templateId }) => {
    const fx = await openCloseFixture()
    await seedStartRows(fx)

    const entry = entryOf(templateId)
    expect(await rendersOf(def, taskContextFor(fx))).toEqual([entry, entry])
  })

  // At a cap of 0 the start needs a row to update, and is null without one.
  it('Lore at a cap of 0, its prose render and its blank one', async () => {
    const fx = await openCloseFixture()
    await fx.ctx.db.insert(lore).values({
      id: 'lore_00000000-0000-4000-8000-00000000c201',
      branchId: fx.branchId,
      title: 'The ferry toll',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })

    const entry = entryOf(TEMPLATE_IDS.closeLore)
    expect(await rendersOf(loreTask, { ...taskContextFor(fx), loreCreateCap: 0 })).toEqual([
      entry,
      entry,
    ])
  })

  it.each(ROW_TASKS)('$name', async ({ def, templateId, contextOf }) => {
    const ctx = await contextOf(await openCloseFixture())

    expect(await rendersOf(def, ctx)).toEqual([entryOf(templateId)])
  })
})
