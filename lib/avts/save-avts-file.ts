import type { AvtsFile } from './envelope'
import { saveJsonFile } from './save-file'

/** `saveJsonFile`, held to a name that ends in `.avts`. */
export function saveAvtsFile(file: AvtsFile): Promise<void> {
  return saveJsonFile(file)
}
