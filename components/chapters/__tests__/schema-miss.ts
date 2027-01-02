import { callWithRetry, parseStructured } from '@/lib/ai'
import { chapterMetadataSchema } from '@/lib/pipeline'

/** The failure detail of a call whose reply the chapter metadata schema refuses. */
export async function schemaMissDetail(): Promise<string> {
  const result = await callWithRetry(
    async () => '{"title":"The Ford"}',
    (reply) => parseStructured(reply, chapterMetadataSchema),
    { maxProviderAttempts: 1, maxParseAttempts: 1, signal: new AbortController().signal },
  )
  if (result.status !== 'failed' || result.error.tier !== 'parse')
    throw new Error('the reply parsed')
  return result.error.detail
}
