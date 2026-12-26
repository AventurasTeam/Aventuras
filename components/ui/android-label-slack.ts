import { Platform } from 'react-native'

// Android may draw a label a sub-pixel past its Yoga frame and wrap the last word out of view;
// a trailing hair space buys ~1dp of slack. lessons-learned/android-text-subpixel-wrap.md.
export const ANDROID_LABEL_SLACK = '\u200A'
/** Goes after a label as wide as its text; empty off Android. */
export const LABEL_SLACK = Platform.OS === 'android' ? ANDROID_LABEL_SLACK : ''
