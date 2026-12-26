import { useWindowDimensions } from 'react-native'

/** The tree's column on tablet and desktop, which is `MasterDetailLayout`'s default. */
export const TREE_WIDTH = 340
/**
 * The narrowest pane whose wide rows keep 120 px for a call's URL and a log's kind, beside a run
 * chip and a trailing action at the widest density. The rows' stories measure it. The pane's border
 * and a classic scrollbar come out of that: 109 px is left for a URL in a 920 px window.
 */
export const STACKED_BELOW = 580

/**
 * Whether the detail pane's Calls and Logs rows take two lines. Read off the window, so the first
 * frame is right; a phone is always under it.
 */
export function useStackedRows(): boolean {
  const { width } = useWindowDimensions()
  return width - TREE_WIDTH < STACKED_BELOW
}
