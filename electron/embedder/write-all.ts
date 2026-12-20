import type { FileHandle } from 'node:fs/promises'

/** A write that took none of its bytes: retrying it would loop. */
export class StalledWriteError extends Error {
  constructor() {
    super('A write to the model folder made no progress')
  }
}

/** Writes all of `bytes`, looping over short writes: a hash taken over the chunk must describe the
 *  bytes on disk. */
export async function writeAll(output: FileHandle, bytes: Uint8Array): Promise<void> {
  let offset = 0
  while (offset < bytes.length) {
    const { bytesWritten } = await output.write(bytes, offset, bytes.length - offset)
    if (bytesWritten <= 0) throw new StalledWriteError()
    offset += bytesWritten
  }
}
