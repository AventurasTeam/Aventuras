import { parseStructured } from '@/lib/ai'
import { chapterMetadataSchema } from '@/lib/pipeline'
import { messageOf } from '@/lib/thrown'

/** The parse detail of a reply the chapter metadata schema refuses: a `ZodError`'s JSON. */
export function schemaMissDetail(): string {
  try {
    parseStructured('{"title":"The Ford"}', chapterMetadataSchema)
  } catch (error) {
    return messageOf(error)
  }
  throw new Error('the reply parsed')
}
