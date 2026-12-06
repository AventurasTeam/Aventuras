// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { recordMutationOrder } from './mutation-order'

const isDialog = (element: Element) => element.getAttribute('role') === 'dialog'

function dialog(): HTMLElement {
  const element = document.createElement('div')
  element.setAttribute('role', 'dialog')
  return element
}

// The observer delivers a task's mutations as one batch, after the task's synchronous work.
const nextBatch = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  document.body.replaceChildren()
})

describe('recordMutationOrder', () => {
  it('keeps the order of one batch that adds the dialog before it removes the row', async () => {
    const row = document.body.appendChild(document.createElement('div'))
    const order = recordMutationOrder(document.body, { removed: row, isAdded: isDialog })

    document.body.appendChild(dialog())
    row.remove()
    await nextBatch()
    order.stop()

    expect(order.events).toEqual(['added', 'removed'])
  })

  it('keeps the order of one batch that removes the row before it adds the dialog', async () => {
    const row = document.body.appendChild(document.createElement('div'))
    const order = recordMutationOrder(document.body, { removed: row, isAdded: isDialog })

    row.remove()
    document.body.appendChild(dialog())
    await nextBatch()
    order.stop()

    expect(order.events).toEqual(['removed', 'added'])
  })

  it('sees the row leave inside a removed subtree, and the dialog arrive inside an added one', async () => {
    const sheet = document.body.appendChild(document.createElement('section'))
    const row = sheet.appendChild(document.createElement('div'))
    const order = recordMutationOrder(document.body, { removed: row, isAdded: isDialog })

    sheet.remove()
    await nextBatch()
    const portal = document.createElement('div')
    portal.appendChild(dialog())
    document.body.appendChild(portal)
    await nextBatch()
    order.stop()

    expect(order.events).toEqual(['removed', 'added'])
  })

  it('records each transition once', async () => {
    const row = document.body.appendChild(document.createElement('div'))
    const order = recordMutationOrder(document.body, { removed: row, isAdded: isDialog })

    row.remove()
    const first = document.body.appendChild(dialog())
    first.remove()
    document.body.appendChild(dialog())
    await nextBatch()
    order.stop()

    expect(order.events).toEqual(['removed', 'added'])
  })
})
