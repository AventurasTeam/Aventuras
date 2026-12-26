import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useDiagnosticsStore } from '@/lib/diagnostics'

/** `useDiagnosticsStore` for the hub's own parts: it rests while another screen covers the hub. */
export function useHubDiagnostics<T>(selector: Parameters<typeof useDiagnosticsStore<T>>[0]): T {
  return useDiagnosticsStore(selector, !useIsRouteFocused())
}
