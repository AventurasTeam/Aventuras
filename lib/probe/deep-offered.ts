// Split by file, never by Platform: the barrel loads under Node, which can't parse React Native's
// source. Typed boolean: tsc sees this file alone, and a literal `true` would hide native's false.
export const DEEP_CAPTURE_OFFERED: boolean = true
