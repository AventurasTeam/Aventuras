import type { ReactElement } from 'react'

import { diagnosticsHubStore } from '@/lib/stores'

import { HubRowList } from '../row-list'
import type { TreeItem } from './tree-items'
import { RunRow, TurnRow } from './turn-rows'
import { endFocus } from './turns-slot'
import type { BoundariesRead } from './use-turn-boundaries'

const keyOfItem = (item: TreeItem): string => item.key

/** The turns and the runs of the open ones, as one list. */
export function TurnTree({
  items,
  read,
  focusKey,
}: {
  items: readonly TreeItem[]
  read: BoundariesRead | null
  /** Null while the tree is hidden or nothing is to be scrolled to. */
  focusKey: string | null
}): ReactElement {
  return (
    <HubRowList
      items={items}
      keyOf={keyOfItem}
      renderRow={(item) =>
        item.kind === 'turn' ? (
          <TurnRow turn={item.turn} expanded={item.expanded} selected={item.selected} read={read} />
        ) : (
          <RunRow run={item.run} selected={item.selected} read={read} />
        )
      }
      focusId={focusKey}
      onFocusDone={() => {
        if (focusKey === null) return
        diagnosticsHubStore.setSlot('turns', (slot) => endFocus(slot, focusKey))
      }}
    />
  )
}
