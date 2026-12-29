import { Platform } from 'react-native'

// color.md → Hover, Links. Both link parts draw from these.
export const LINK_TEXT_CLASS = 'text-fg-primary underline'
export const LINK_FOCUS_CLASS = Platform.select({
  web: 'cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
})
