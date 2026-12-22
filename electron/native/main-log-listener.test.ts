import type { IpcRenderer } from 'electron'
import { describe, expect, expectTypeOf, it } from 'vitest'

import { NATIVE_CHANNELS } from './channels'
import { createMainLogListener, type MainLogIpc } from './main-log-listener'
import type { MainLogRecord } from './types'

type Listener = Parameters<MainLogIpc['on']>[1]

const RECORD: MainLogRecord = {
  level: 'warn',
  kind: 'embedder.file_cleanup_failed',
  fields: { file: 'model.onnx.part' },
  emittedAt: 1_000,
}

function fakeIpc() {
  const calls: string[] = []
  const listeners = new Map<string, Set<Listener>>()
  const ipc: MainLogIpc = {
    on(channel, listener) {
      calls.push(`on ${channel}`)
      listeners.set(channel, new Set([...(listeners.get(channel) ?? []), listener]))
    },
    removeListener(channel, listener) {
      calls.push(`remove ${channel}`)
      listeners.get(channel)?.delete(listener)
    },
    send(channel) {
      calls.push(`send ${channel}`)
    },
  }
  return {
    ipc,
    calls,
    sent: () =>
      calls.filter((call) => call.startsWith('send ')).map((call) => call.slice('send '.length)),
    removals: () => calls.filter((call) => call.startsWith('remove ')),
    deliver: (record: MainLogRecord) => {
      for (const listener of [...(listeners.get(NATIVE_CHANNELS.mainLog) ?? [])]) {
        listener({}, record)
      }
    },
    listening: () => listeners.get(NATIVE_CHANNELS.mainLog)?.size ?? 0,
  }
}

describe('createMainLogListener', () => {
  it('registers on the main-log channel, then subscribes main, for the first listener only', () => {
    const fake = fakeIpc()
    const onMainLog = createMainLogListener(fake.ipc)

    onMainLog(() => {})
    onMainLog(() => {})

    expect(fake.calls).toEqual([
      `on ${NATIVE_CHANNELS.mainLog}`,
      `send ${NATIVE_CHANNELS.subscribeMainLogs}`,
      `on ${NATIVE_CHANNELS.mainLog}`,
    ])
  })

  it('hands every listener the record main sent', () => {
    const fake = fakeIpc()
    const onMainLog = createMainLogListener(fake.ipc)
    const first: MainLogRecord[] = []
    const second: MainLogRecord[] = []
    onMainLog((record) => first.push(record))
    onMainLog((record) => second.push(record))

    fake.deliver(RECORD)

    expect(first).toEqual([RECORD])
    expect(second).toEqual([RECORD])
  })

  it('unsubscribes main only when the last listener is removed', () => {
    const fake = fakeIpc()
    const onMainLog = createMainLogListener(fake.ipc)
    const removeFirst = onMainLog(() => {})
    const removeSecond = onMainLog(() => {})

    removeFirst()
    expect(fake.sent()).toEqual([NATIVE_CHANNELS.subscribeMainLogs])

    removeSecond()
    expect(fake.sent()).toEqual([
      NATIVE_CHANNELS.subscribeMainLogs,
      NATIVE_CHANNELS.unsubscribeMainLogs,
    ])
    expect(fake.listening()).toBe(0)
  })

  it('removes once when a closure is called twice', () => {
    const fake = fakeIpc()
    const onMainLog = createMainLogListener(fake.ipc)
    const removeFirst = onMainLog(() => {})
    const kept: MainLogRecord[] = []
    onMainLog((record) => kept.push(record))

    removeFirst()
    removeFirst()

    expect(fake.removals()).toHaveLength(1)
    expect(fake.sent()).toEqual([NATIVE_CHANNELS.subscribeMainLogs])
    fake.deliver(RECORD)
    expect(kept).toEqual([RECORD])
  })

  it('subscribes main again for a listener added after the last one went', () => {
    const fake = fakeIpc()
    const onMainLog = createMainLogListener(fake.ipc)

    onMainLog(() => {})()
    onMainLog(() => {})

    expect(fake.sent()).toEqual([
      NATIVE_CHANNELS.subscribeMainLogs,
      NATIVE_CHANNELS.unsubscribeMainLogs,
      NATIVE_CHANNELS.subscribeMainLogs,
    ])
  })

  // Checked by `tsc -p electron/tsconfig.json`, not at run time.
  it("accepts Electron's ipcRenderer", () => {
    expectTypeOf<IpcRenderer>().toExtend<MainLogIpc>()
  })
})
