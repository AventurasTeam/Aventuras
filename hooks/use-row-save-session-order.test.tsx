// @vitest-environment jsdom
import { zodResolver } from '@hookform/resolvers/zod'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { inShownOrder } from './use-card-keys'
import { useRowSaveSession } from './use-row-save-session'

const schema = z.object({
  title: z.string(),
  links: z.array(z.object({ name: z.string(), view: z.string() })),
})
type Draft = z.infer<typeof schema>

const link = (name: string, view = '') => ({ name, view })
const draftOf = (...links: Draft['links']): Draft => ({ title: 'Kael', links })

const arrange = (values: Draft, shown: Draft): Draft => ({
  ...values,
  links: inShownOrder(values.links, shown.links, (l) => l.name),
})
const same = (text: string) => text

afterEach(cleanup)

/** The route's side: `values` come sorted by name, a save storing them mid-commit. */
function open(initial: Draft) {
  let stored = initial
  let duringSave: () => void = () => {}
  let settle: (() => void) | undefined
  let holds = false
  const hook = renderHook(
    ({ rowKey, values }: { rowKey: string; values: Draft }) =>
      useRowSaveSession<Draft>({
        rowKey,
        values,
        arrange,
        resolver: zodResolver(schema),
        fieldLabel: same,
        issueText: same,
        failureText: () => 'failed',
        commit: async (draft) => {
          stored = {
            ...draft,
            links: [...draft.links].sort((a, b) => a.name.localeCompare(b.name)),
          }
          hook.rerender({ rowKey, values: stored })
          duringSave()
          if (holds) await new Promise<void>((resolve) => (settle = resolve))
          return { status: 'ok' }
        },
      }),
    { initialProps: { rowKey: 'kael', values: initial } },
  )
  const session = () => hook.result.current
  return {
    session,
    links: () => session().form.getValues('links'),
    names: () =>
      session()
        .form.getValues('links')
        .map((l) => l.name),
    edit: (links: Draft['links']) =>
      act(() => session().form.setValue('links', links, { shouldDirty: true })),
    patch: (...links: Draft['links']) =>
      act(() => hook.rerender({ rowKey: 'kael', values: draftOf(...links) })),
    show: (rowKey: string, values: Draft) => act(() => hook.rerender({ rowKey, values })),
    save: () => act(async () => void (await session().save())),
    typeDuringSave: (run: () => void) => (duringSave = run),
    /** A save whose stored rows have rendered before it returns. */
    saveAfterRender: async (during: () => void = () => {}) => {
      holds = true
      let saving: Promise<unknown> | undefined
      settle = undefined
      await act(async () => void (saving = session().save()))
      await vi.waitFor(() => expect(settle).toBeDefined())
      during()
      await act(async () => {
        settle!()
        await saving
      })
    },
  }
}

describe('a list the session keeps in the order it shows', () => {
  it('stays put through a save that re-sorts it, two new rows included, and reads clean', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Sage'), link('Brannoc')])

    await pane.save()

    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Sage', 'Brannoc'])
    expect(pane.session().dirty).toBe(false)
  })

  it('keeps what is typed during the save in its row, as the only edit', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc', 'foe')])
    pane.typeDuringSave(() =>
      pane.session().form.setValue('links.2.view', 'foeXY', { shouldDirty: true }),
    )

    await pane.save()

    expect(pane.links()).toEqual([link('Mira'), link('Vorne'), link('Brannoc', 'foeXY')])
    act(() => pane.session().form.setValue('links.2.view', 'foe', { shouldDirty: true }))
    expect(pane.session().dirty).toBe(false)
  })

  it('stays put where the stored rows render before the save returns', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc')])

    await pane.saveAfterRender()

    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Brannoc'])
    expect(pane.session().dirty).toBe(false)
  })

  it('reads an unedited list as untouched by a save of another field', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc')])
    await pane.save()
    act(() => pane.session().form.setValue('title', 'Kael Vane', { shouldDirty: true }))

    // The list is stored sorted and shown unsorted; a pass then adds to it mid-save.
    await pane.saveAfterRender(() =>
      pane.show('kael', {
        title: 'Kael Vane',
        links: [link('Anya'), link('Brannoc'), link('Mira'), link('Vorne')],
      }),
    )

    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Brannoc', 'Anya'])
    expect(pane.session().dirty).toBe(false)
  })

  it('takes every row that passes add while a save of another field is out', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc')])
    await pane.save()
    act(() => pane.session().form.setValue('title', 'Kael Vane', { shouldDirty: true }))
    const stored = [link('Brannoc'), link('Mira'), link('Vorne')]

    await pane.saveAfterRender(() => {
      pane.show('kael', { title: 'Kael Vane', links: [link('Anya'), ...stored] })
      pane.show('kael', { title: 'Kael Vane', links: [link('Anya'), ...stored, link('Zed')] })
    })

    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Brannoc', 'Anya', 'Zed'])
    expect(pane.session().dirty).toBe(false)
  })

  it('takes every row that passes add once its own save has rendered', async () => {
    const pane = open(draftOf(link('Mira', 'ally')))
    pane.edit([link('Mira', 'kin')])
    const stored = (...more: Draft['links']) => ({
      title: 'Kael',
      links: [link('Mira', 'kin'), ...more],
    })

    await pane.saveAfterRender(() => {
      pane.show('kael', stored(link('Vorne')))
      pane.show('kael', stored(link('Vorne'), link('Zed')))
    })

    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Zed'])
    expect(pane.session().dirty).toBe(false)
  })

  it('shows the row as an update took it back, where that lands before the save returns', async () => {
    const before = draftOf(link('Mira', 'ally'))
    const pane = open(before)
    pane.edit([link('Mira', 'kin'), link('Vorne')])

    await pane.saveAfterRender(() => pane.show('kael', before))

    expect(pane.links()).toEqual([link('Mira', 'ally')])
    expect(pane.session().dirty).toBe(false)
  })

  it('takes a row a pass adds at the end, and drops one it removes, reading clean', () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))

    pane.patch(link('Anya'), link('Mira'), link('Vorne'))
    expect(pane.names()).toEqual(['Mira', 'Vorne', 'Anya'])
    expect(pane.session().dirty).toBe(false)

    pane.patch(link('Anya'), link('Vorne'))
    expect(pane.names()).toEqual(['Vorne', 'Anya'])
    expect(pane.session().dirty).toBe(false)
  })

  it('discards back to the order shown, a removed row in its old place', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc')])
    await pane.save()

    pane.edit([link('Mira'), link('Brannoc', 'kin')])
    act(() => pane.session().discard())

    expect(pane.links()).toEqual([link('Mira'), link('Vorne'), link('Brannoc')])
    expect(pane.session().dirty).toBe(false)
  })

  it('is sorted again when the row is opened again', async () => {
    const pane = open(draftOf(link('Mira'), link('Vorne')))
    pane.edit([link('Mira'), link('Vorne'), link('Brannoc')])
    await pane.save()

    pane.show('vorne', draftOf(link('Kael')))
    pane.show('kael', draftOf(link('Brannoc'), link('Mira'), link('Vorne')))

    expect(pane.names()).toEqual(['Brannoc', 'Mira', 'Vorne'])
    expect(pane.session().dirty).toBe(false)
  })
})
