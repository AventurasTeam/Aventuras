import {
  AbortController as RNAbortController,
  AbortSignal as RNAbortSignal,
} from 'abort-controller'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { installAbortSignalShims } from './abort-signal'

// Node's own, kept before any case swaps the globals.
const NodeAbortController = globalThis.AbortController

// As React Native's setUpXHR.js does at boot. The globals keep their DOM types, so a case reads
// abort-controller 3's classes through them; the import's own class type has neither member.
function useReactNativeAbortClasses(): void {
  vi.stubGlobal('AbortController', RNAbortController)
  vi.stubGlobal('AbortSignal', RNAbortSignal)
}

function thrownBy(run: () => void): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

afterEach(() => {
  // The class is shared by every case in the file, so what one case installed goes.
  Reflect.deleteProperty(RNAbortSignal, 'any')
  Reflect.deleteProperty(RNAbortSignal.prototype, 'throwIfAborted')
  vi.unstubAllGlobals()
})

// lessons-learned/hermes-missing-builtins.md: React Native's AbortSignal lacks both methods.
describe('installAbortSignalShims', () => {
  it("installs both on abort-controller 3's class and returns their names", () => {
    useReactNativeAbortClasses()
    expect(AbortSignal).toBe(RNAbortSignal)
    expect(typeof AbortSignal.any).toBe('undefined')

    expect(installAbortSignalShims(AbortSignal)).toEqual(['any', 'throwIfAborted'])

    expect(typeof AbortSignal.any).toBe('function')
    expect(typeof new AbortController().signal.throwIfAborted).toBe('function')
  })

  it("leaves Node's own methods in place and installs nothing", () => {
    const nodeAny = AbortSignal.any
    const nodeThrowIfAborted = AbortSignal.prototype.throwIfAborted

    expect(installAbortSignalShims(AbortSignal)).toEqual([])

    expect(AbortSignal.any).toBe(nodeAny)
    expect(AbortSignal.prototype.throwIfAborted).toBe(nodeThrowIfAborted)
  })

  it('installs each method only where it is missing', () => {
    const ownAny = (signals: AbortSignal[]): AbortSignal => signals[0]!
    const signalClass: Parameters<typeof installAbortSignalShims>[0] = {
      any: ownAny,
      prototype: {},
    }

    expect(installAbortSignalShims(signalClass)).toEqual(['throwIfAborted'])

    expect(signalClass.any).toBe(ownAny)
    expect(typeof signalClass.prototype.throwIfAborted).toBe('function')
  })

  it('runs from the polyfills entry on the global AbortSignal', async () => {
    useReactNativeAbortClasses()
    vi.resetModules()

    await import('./index')

    expect(typeof AbortSignal.any).toBe('function')
    expect(typeof AbortSignal.prototype.throwIfAborted).toBe('function')
  })
})

describe('AbortSignal.any, as installed', () => {
  it('aborts on the first source to abort, and not before', () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)
    const first = new AbortController()
    const second = new AbortController()

    const merged = AbortSignal.any([first.signal, second.signal])

    expect(merged).toBeInstanceOf(RNAbortSignal)
    expect(merged.aborted).toBe(false)
    second.abort()
    expect(merged.aborted).toBe(true)
  })

  it('returns an aborted signal at once for a source already aborted, adding no listener', () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)
    const live = new AbortController()
    const done = new AbortController()
    done.abort()
    const added = vi.spyOn(live.signal, 'addEventListener')

    const merged = AbortSignal.any([live.signal, done.signal])

    expect(merged.aborted).toBe(true)
    expect(added).not.toHaveBeenCalled()
  })

  it('removes its listener from every source once it aborts', () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)
    const sources = [new AbortController(), new AbortController()]
    const added = sources.map(({ signal }) => vi.spyOn(signal, 'addEventListener'))
    const removed = sources.map(({ signal }) => vi.spyOn(signal, 'removeEventListener'))
    const merged = AbortSignal.any(sources.map(({ signal }) => signal))
    let fired = 0
    merged.addEventListener('abort', () => {
      fired += 1
    })

    sources[0]!.abort()
    sources[1]!.abort()

    expect(fired).toBe(1)
    sources.forEach((_, i) => {
      expect(added[i]).toHaveBeenCalledOnce()
      const [, listener] = added[i]!.mock.calls[0]!
      expect(removed[i]).toHaveBeenCalledOnce()
      expect(removed[i]).toHaveBeenCalledWith('abort', listener)
    })
  })

  it('returns a signal that is not aborted for no sources', () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)

    expect(AbortSignal.any([]).aborted).toBe(false)
  })
})

describe('AbortSignal.prototype.throwIfAborted, as installed', () => {
  it('returns before the abort and throws an AbortError after it', () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)
    const controller = new AbortController()

    expect(thrownBy(() => controller.signal.throwIfAborted())).toBeUndefined()
    controller.abort()

    const thrown = thrownBy(() => controller.signal.throwIfAborted())
    expect(thrown).toBeInstanceOf(Error)
    expect(thrown).toMatchObject({ name: 'AbortError', message: 'This operation was aborted' })
  })

  // abort-controller 3 drops the reason; a class that keeps one gets it thrown back.
  it("throws the signal's reason when it has one", () => {
    useReactNativeAbortClasses()
    installAbortSignalShims(AbortSignal)
    const withReason = new NodeAbortController()
    withReason.abort('stop')

    expect(thrownBy(() => AbortSignal.prototype.throwIfAborted.call(withReason.signal))).toBe(
      'stop',
    )
  })
})
