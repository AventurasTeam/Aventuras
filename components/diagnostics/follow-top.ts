import { PixelRatio, Platform } from 'react-native'

// About a card, or a row and a half: with the newest still that near the top, a new one shows.
export const FOLLOW_TOP_DP = 96

/** A native list's `autoscrollToTopThreshold`. Android compares it with physical pixels, iOS with points. */
export function followTopThreshold(): number {
  return Platform.OS === 'android'
    ? PixelRatio.getPixelSizeForLayoutSize(FOLLOW_TOP_DP)
    : FOLLOW_TOP_DP
}
