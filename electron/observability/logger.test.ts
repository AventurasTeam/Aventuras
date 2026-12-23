import type { WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import {
  __resetMainLogForTest,
  MAIN_LOG_BUFFER_CAP,
  MAIN_MIRRORED_KINDS,
  mainLog,
  sanitizeFields,
  subscribeMainLogs,
  unsubscribeMainLogs,
  type MainLogSender,
} from './logger'
import { NATIVE_CHANNELS } from '../native/channels'
import type { MainLogRecord } from '../native/types'

type SendBehaviour = (sendCount: number, record: MainLogRecord) => void

function fakeSender(behaviour: SendBehaviour = () => {}) {
  const received: MainLogRecord[] = []
  const channels = new Set<string>()
  const listeners = new Map<string, Set<() => void>>()
  let destroyed = false
  let crashed = false
  let sends = 0
  const sender: MainLogSender = {
    send(channel, record) {
      sends += 1
      behaviour(sends, record)
      channels.add(channel)
      received.push(record)
    },
    isDestroyed: () => destroyed,
    isCrashed: () => crashed,
    on(event, listener) {
      listeners.set(event, new Set([...(listeners.get(event) ?? []), listener]))
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener)
    },
  }
  return {
    sender,
    received,
    channels,
    ns: () => received.map((record) => record.fields.n),
    fire: (event: string) => {
      for (const listener of [...(listeners.get(event) ?? [])]) listener()
    },
    destroy: () => {
      destroyed = true
    },
    crash: () => {
      crashed = true
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  }
}

function throwingSender() {
  return fakeSender(() => {
    throw new Error('render frame disposed')
  })
}

function emitNumbered(from: number, to: number): void {
  for (let n = from; n < to; n++) mainLog.warn('embedder.file_cleanup_failed', { n })
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i)

function nested(value: unknown, hops: number): unknown {
  let current = value
  for (let hop = 0; hop < hops; hop++) current = (current as { n: unknown }).n
  return current
}

describe('mainLog', () => {
  beforeEach(() => {
    __resetMainLogForTest()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds the record it sends: level, kind, sanitized fields and the emission time', () => {
    vi.spyOn(Date, 'now').mockReturnValue(4_242)
    const page = fakeSender()
    subscribeMainLogs(page.sender)

    mainLog.debug('bootstrap.ui_language_read_failed', { error: 'locked' })
    mainLog.warn('embedder.file_cleanup_failed')

    expect(page.received).toEqual([
      {
        level: 'debug',
        kind: 'bootstrap.ui_language_read_failed',
        fields: { error: 'locked' },
        emittedAt: 4_242,
      },
      { level: 'warn', kind: 'embedder.file_cleanup_failed', fields: {}, emittedAt: 4_242 },
    ])
  })

  describe('the pre-attach buffer', () => {
    it('holds records while no one subscribes, dropping the oldest past the cap', () => {
      expect(MAIN_LOG_BUFFER_CAP).toBe(100)
      emitNumbered(0, MAIN_LOG_BUFFER_CAP + 1)

      const first = fakeSender()
      subscribeMainLogs(first.sender)

      expect(first.ns()).toEqual(range(1, 101))
    })

    it('drains to a subscriber in order on the main-log channel, then sends live records', () => {
      emitNumbered(0, 3)
      const first = fakeSender()

      subscribeMainLogs(first.sender)
      emitNumbered(3, 4)

      expect(first.ns()).toEqual([0, 1, 2, 3])
      expect([...first.channels]).toEqual([NATIVE_CHANNELS.mainLog])
    })

    it('sends a subscriber that joins an empty buffer live records only', () => {
      emitNumbered(0, 2)
      const first = fakeSender()
      subscribeMainLogs(first.sender)
      const second = fakeSender()

      subscribeMainLogs(second.sender)
      emitNumbered(2, 3)

      expect(first.ns()).toEqual([0, 1, 2])
      expect(second.ns()).toEqual([2])
    })

    it('buffers again once every subscriber has gone, and drains to the next subscriber first', () => {
      emitNumbered(0, 1)
      const page = fakeSender()
      subscribeMainLogs(page.sender)
      emitNumbered(1, 2)

      page.fire('did-navigate')
      emitNumbered(2, 4)
      subscribeMainLogs(page.sender)
      emitNumbered(4, 5)

      expect(page.ns()).toEqual([0, 1, 2, 3, 4])
    })

    it('returns a live record to the buffer when its only subscriber is already destroyed', () => {
      const gone = fakeSender()
      subscribeMainLogs(gone.sender)
      gone.destroy()

      emitNumbered(0, 1)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(gone.ns()).toEqual([])
      expect(next.ns()).toEqual([0])
    })

    it('returns a live record to the buffer when its only subscriber has crashed', () => {
      const crashed = fakeSender()
      subscribeMainLogs(crashed.sender)
      crashed.crash()

      emitNumbered(0, 1)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(crashed.ns()).toEqual([])
      expect(next.ns()).toEqual([0])
    })

    it('returns a live record to the buffer when every subscriber throws', () => {
      subscribeMainLogs(throwingSender().sender)

      emitNumbered(0, 1)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(next.ns()).toEqual([0])
    })

    it('keeps the newest records, in order, through a flood no subscriber receives', () => {
      subscribeMainLogs(throwingSender().sender)

      emitNumbered(0, 150)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(next.ns()).toEqual(range(50, 150))
    })

    it('keeps no copy of a live record that one of two subscribers received', () => {
      subscribeMainLogs(throwingSender().sender)
      const healthy = fakeSender()
      subscribeMainLogs(healthy.sender)

      emitNumbered(0, 1)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(healthy.ns()).toEqual([0])
      expect(next.ns()).toEqual([])
    })
  })

  describe('the drain', () => {
    it('puts the records a throwing send left unsent back at the front, in order', () => {
      emitNumbered(0, 3)
      const first = fakeSender((sendCount) => {
        if (sendCount === 2) throw new Error('send failed')
      })

      subscribeMainLogs(first.sender)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(first.ns()).toEqual([0])
      expect(next.ns()).toEqual([1, 2])
    })

    it('drains nothing twice when a send subscribes another window mid-drain', () => {
      emitNumbered(0, 3)
      const second = fakeSender()
      const first = fakeSender((sendCount) => {
        if (sendCount === 1) subscribeMainLogs(second.sender)
      })

      subscribeMainLogs(first.sender)
      emitNumbered(3, 4)

      expect(first.ns()).toEqual([0, 1, 2, 3])
      expect(second.ns()).toEqual([3])
    })

    it('leaves the buffer for the next subscriber when a crashed sender subscribes', () => {
      emitNumbered(0, 2)
      const crashed = fakeSender()
      crashed.crash()

      subscribeMainLogs(crashed.sender)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(crashed.ns()).toEqual([])
      expect(next.ns()).toEqual([0, 1])
    })

    it('drops the oldest when the returned records overfill the buffer', () => {
      emitNumbered(0, 100)
      const first = fakeSender((sendCount) => {
        if (sendCount === 1) emitNumbered(100, 101)
        throw new Error('send failed')
      })

      subscribeMainLogs(first.sender)
      const next = fakeSender()
      subscribeMainLogs(next.sender)

      expect(next.ns()).toEqual(range(1, 101))
    })
  })

  describe('a subscription', () => {
    it.each(['destroyed', 'render-process-gone', 'did-navigate'] as const)(
      'ends on %s and leaves no listener behind',
      (event) => {
        const page = fakeSender()
        subscribeMainLogs(page.sender)

        page.fire(event)
        emitNumbered(0, 1)

        expect(page.ns()).toEqual([])
        expect(page.listenerCount()).toBe(0)
      },
    )

    it('survives an in-page navigation', () => {
      const page = fakeSender()
      subscribeMainLogs(page.sender)

      page.fire('did-navigate-in-page')
      emitNumbered(0, 1)

      expect(page.ns()).toEqual([0])
    })

    it('ends on unsubscribe and leaves no listener behind', () => {
      const page = fakeSender()
      subscribeMainLogs(page.sender)

      unsubscribeMainLogs(page.sender)
      emitNumbered(0, 1)

      expect(page.ns()).toEqual([])
      expect(page.listenerCount()).toBe(0)
    })

    it('re-registers once when the same sender subscribes again', () => {
      const page = fakeSender()
      subscribeMainLogs(page.sender)
      subscribeMainLogs(page.sender)

      expect(page.listenerCount()).toBe(3)
      emitNumbered(0, 1)
      expect(page.ns()).toEqual([0])
      page.fire('did-navigate')
      expect(page.listenerCount()).toBe(0)
    })

    it('outlives its predecessor when an earlier listener of the teardown event subscribes again', () => {
      const page = fakeSender()
      page.sender.on('did-navigate', () => subscribeMainLogs(page.sender))
      subscribeMainLogs(page.sender)

      // The event still reaches the replaced registration: an emitter fires a snapshot of its list.
      page.fire('did-navigate')
      emitNumbered(0, 1)

      expect(page.ns()).toEqual([0])
    })

    it('drains to a sender that subscribes again', () => {
      const page = fakeSender((sendCount) => {
        if (sendCount === 1) throw new Error('send failed')
      })
      subscribeMainLogs(page.sender)
      emitNumbered(0, 1)

      subscribeMainLogs(page.sender)

      expect(page.ns()).toEqual([0])
    })
  })

  describe('fields', () => {
    it('reach the sender structured-clone safe: cycles, depth, errors, functions, symbols, bigints', () => {
      const cyclic: Record<string, unknown> = { name: 'loop' }
      cyclic.self = cyclic
      let deep: unknown = 'bottom'
      for (let level = 0; level < 10; level++) deep = { n: deep }
      const error = new TypeError('bad header')
      const page = fakeSender()
      subscribeMainLogs(page.sender)

      mainLog.warn('embedder.import_cleanup_failed', {
        cyclic,
        deep,
        error,
        list: [error, cyclic],
        fn: function cleanup() {},
        sym: Symbol('handle'),
        big: 10n,
      })

      const [{ fields }] = page.received
      expect(() => structuredClone(fields)).not.toThrow()
      const sanitizedError = { name: 'TypeError', message: 'bad header', stack: error.stack }
      expect(fields.cyclic).toEqual({ name: 'loop', self: '[Circular]' })
      expect(fields.error).toEqual(sanitizedError)
      expect(fields.list).toEqual([sanitizedError, { name: 'loop', self: '[Circular]' }])
      expect(fields.fn).toBe('[Function: cleanup]')
      expect(fields.sym).toBe('Symbol(handle)')
      expect(fields.big).toBe('10')
      expect(nested(fields.deep, 5)).toEqual({ n: '[MaxDepth]' })
    })

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a string', 'busy'],
      ['a number', 3],
      ['an array', [1, 2]],
      ['a function', () => 1],
    ] as const)('become an empty record from %s', (_label, input) => {
      expect(sanitizeFields(input)).toEqual({})
    })

    it('mark a record that holds itself, an array that holds itself, and arrays nested too deep', () => {
      const fields: Record<string, unknown> = { name: 'loop' }
      fields.self = fields
      const list: unknown[] = ['first']
      list.push(list)

      expect(sanitizeFields(fields)).toEqual({ name: 'loop', self: '[Circular]' })
      expect(sanitizeFields({ list })).toEqual({ list: ['first', '[Circular]'] })
      expect(sanitizeFields({ deep: [[[[[[[['bottom']]]]]]]] })).toEqual({
        deep: [[[[[['[MaxDepth]']]]]]],
      })
    })

    it('copy a shared reference that is not a cycle', () => {
      const shared = { dir: 'model' }

      expect(sanitizeFields({ a: shared, b: shared })).toEqual({
        a: { dir: 'model' },
        b: { dir: 'model' },
      })
    })

    it('write a date as its ISO time and a value whose read throws as a marker', () => {
      const unreadable = Object.defineProperty({}, 'size', {
        enumerable: true,
        get() {
          throw new Error('gone')
        },
      })

      expect(sanitizeFields({ at: new Date(0), unreadable })).toEqual({
        at: '1970-01-01T00:00:00.000Z',
        unreadable: { size: '[Unserializable]' },
      })
    })

    it('write a stackless error, an invalid date and an unnamed function as plain values', () => {
      const stackless = new Error('no trace')
      stackless.stack = undefined

      expect(
        sanitizeFields({ stackless, at: new Date(Number.NaN), run: (() => () => {})() }),
      ).toEqual({
        stackless: { name: 'Error', message: 'no trace', stack: '' },
        at: 'Invalid Date',
        run: '[Function: anonymous]',
      })
    })

    it('become an empty record when their keys cannot be listed', () => {
      const hostile = new Proxy(
        {},
        {
          ownKeys() {
            throw new Error('revoked')
          },
        },
      )

      expect(sanitizeFields(hostile)).toEqual({})
    })

    it('become an empty record from a revoked proxy, whose every read throws', () => {
      const { proxy, revoke } = Proxy.revocable({}, {})
      revoke()

      expect(sanitizeFields(proxy)).toEqual({})
    })
  })

  describe('never throws', () => {
    it('when a subscriber throws, live or mid-drain', () => {
      emitNumbered(0, 2)
      const broken = throwingSender()

      expect(() => subscribeMainLogs(broken.sender)).not.toThrow()
      expect(() => mainLog.warn('embedder.file_cleanup_failed', { n: 2 })).not.toThrow()
    })

    it("when fields can't be read, still delivering the record", () => {
      const page = fakeSender()
      subscribeMainLogs(page.sender)
      const hostile = new Proxy(
        {},
        {
          ownKeys() {
            throw new Error('revoked')
          },
        },
      )

      expect(() => mainLog.warn('embedder.file_cleanup_failed', hostile)).not.toThrow()
      expect(page.received).toHaveLength(1)
      expect(page.received[0].kind).toBe('embedder.file_cleanup_failed')
      expect(page.received[0].fields).toEqual({})
    })

    it('when the console throws, still delivering the record', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {
        throw new Error('console unavailable')
      })
      const page = fakeSender()
      subscribeMainLogs(page.sender)

      expect(() =>
        mainLog.error('app.unhandled_rejection', { error: 'Error: boom', id: 'main:0' }),
      ).not.toThrow()
      expect(page.received).toHaveLength(1)
    })
  })

  describe("Node's console", () => {
    it('prints only the two always-recorded kinds', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})

      mainLog.error('app.unhandled_rejection', { error: 'Error: boom', id: 'main:0' })
      mainLog.warn('app.rejection_handled_late', { id: 'main:0' })
      mainLog.warn('embedder.session_release_failed', { dir: 'model', error: 'busy' })
      mainLog.warn('bootstrap.ui_language_read_failed', { error: 'locked' })
      mainLog.error('app.window_load_failed', { error: 'other' })
      mainLog.debug('embedder.probe_ran')

      expect(error.mock.calls).toEqual([
        ['app.unhandled_rejection', { error: 'Error: boom', id: 'main:0' }],
      ])
      expect(warn.mock.calls).toEqual([['app.rejection_handled_late', { id: 'main:0' }]])
      expect(debug).not.toHaveBeenCalled()
      expect([...MAIN_MIRRORED_KINDS]).toEqual([
        'app.unhandled_rejection',
        'app.rejection_handled_late',
      ])
    })
  })

  // Checked by `tsc -p electron/tsconfig.json`, not at run time.
  it("accepts Electron's WebContents as a sender", () => {
    expectTypeOf<WebContents>().toExtend<MainLogSender>()
  })
})
