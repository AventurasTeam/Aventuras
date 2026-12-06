// Platform.OS is always 'web' off native. Importing react-native for it would put its Flow source
// on the barrel's import graph, which node-run probes and benches can't parse.
export const RUNTIME_OS = 'web'
