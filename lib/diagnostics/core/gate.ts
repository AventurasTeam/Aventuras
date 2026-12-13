type GateThunks = { isEnabled: () => boolean; isDebugEnabled: () => boolean }

const OFF: GateThunks = { isEnabled: () => false, isDebugEnabled: () => false }

let gate: GateThunks = OFF

/** True in a dev build. `__DEV__` is undefined outside Metro's bundle (vitest, node scripts): false there. */
export function isDevDiagnosticsForced(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__
}

export function configureDiagnosticsGate(thunks: GateThunks): void {
  gate = thunks
}

export function isDiagnosticsEnabled(): boolean {
  return gate.isEnabled()
}

export function isDiagnosticsDebugEnabled(): boolean {
  return gate.isDebugEnabled()
}

export function __resetDiagnosticsGate(): void {
  gate = OFF
}
