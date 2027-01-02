import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

export type LeadPickerRequest = { branchId: string }

const store = createStore<{ request: LeadPickerRequest | null }>()(() => ({ request: null }))

/** The root lead picker's request, for any story's branch, open or not. */
export const leadPickerStore = {
  useRequest: <T>(selector: (request: LeadPickerRequest | null) => T): T =>
    useStore(store, (s) => selector(s.request)),
  getState: (): { request: LeadPickerRequest | null } => store.getState(),
  /**
   * Runs no surface guard, unlike `openCloseModal`: a pick writes at once and leaves nothing, and
   * over an unsaved mode waiting for a lead a guard could only offer to discard that mode.
   */
  openLeadPicker: ({ branchId }: LeadPickerRequest): void =>
    store.setState({ request: { branchId } }),
  closeLeadPicker: (): void => store.setState({ request: null }),
  __reset: (): void => store.setState({ request: null }),
}
