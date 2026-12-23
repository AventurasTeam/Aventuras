import { NATIVE_CHANNELS } from './channels'
import type { MainLogRecord } from './types'

type Channels = typeof NATIVE_CHANNELS
type MainLogIpcListener = (event: unknown, record: MainLogRecord) => void

export type MainLogIpc = {
  on(channel: Channels['mainLog'], listener: MainLogIpcListener): unknown
  removeListener(channel: Channels['mainLog'], listener: MainLogIpcListener): unknown
  send(channel: Channels['subscribeMainLogs' | 'unsubscribeMainLogs']): void
}

// One unsubscribe tears down the window's whole subscription in main, so only the last
// listener's removal may send it.
export function createMainLogListener(
  ipc: MainLogIpc,
): (cb: (record: MainLogRecord) => void) => () => void {
  let listeners = 0
  return (cb) => {
    const listener = (_event: unknown, record: MainLogRecord): void => cb(record)
    ipc.on(NATIVE_CHANNELS.mainLog, listener)
    listeners += 1
    if (listeners === 1) ipc.send(NATIVE_CHANNELS.subscribeMainLogs)
    let active = true
    return () => {
      if (!active) return
      active = false
      ipc.removeListener(NATIVE_CHANNELS.mainLog, listener)
      listeners -= 1
      if (listeners === 0) ipc.send(NATIVE_CHANNELS.unsubscribeMainLogs)
    }
  }
}
