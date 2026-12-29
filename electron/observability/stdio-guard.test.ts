import { EventEmitter } from 'node:events'

import { describe, expect, it } from 'vitest'

import { ignoreStdioErrors } from './stdio-guard'

describe('ignoreStdioErrors', () => {
  it.each(['EPIPE', 'EIO'])('keeps a %s on either stream from being thrown', (code) => {
    const streams = [new EventEmitter(), new EventEmitter()]
    const fail = (stream: EventEmitter) =>
      stream.emit('error', Object.assign(new Error(`write ${code}`), { code }))
    for (const stream of streams) expect(() => fail(stream)).toThrow(code)

    ignoreStdioErrors(streams)

    for (const stream of streams) {
      expect(() => fail(stream)).not.toThrow()
      // Each later print fails the same way.
      expect(() => fail(stream)).not.toThrow()
    }
  })

  it("guards the process's own stdout and stderr by default", () => {
    const streams = [process.stdout, process.stderr]
    const before = streams.map((stream) => stream.listeners('error'))

    ignoreStdioErrors()

    for (const [i, stream] of streams.entries()) {
      const added = stream.listeners('error').filter((listener) => !before[i].includes(listener))
      expect(added).toHaveLength(1)
      stream.off('error', added[0] as () => void)
    }
  })
})
