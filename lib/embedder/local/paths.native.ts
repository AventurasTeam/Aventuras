import { Directory, Paths } from 'expo-file-system'

import { sanitizeModelDirName } from './sanitize'
import { isValidModelId } from '../download/hf-model'

// Android canon roots embedders at <internal>/files/embedders/, iOS at
// <documents>/embedders/ (docs/memory/model-management.md → Storage layout).
// Paths.document maps to both platforms' document directory.
export function embeddersRoot(): Directory {
  return new Directory(Paths.document, 'embedders')
}

/** The model's folder; throws when another folder's name differs from it in case only, as desktop's
 *  resolveModelDir does: a damaged row's id derived from that folder would act on this one. */
export function modelDir(modelId: string): Directory {
  const root = embeddersRoot()
  const name = sanitizeModelDirName(modelId)
  if (root.exists) {
    const clash = root
      .list()
      .find((entry) => entry.name !== name && entry.name.toLowerCase() === name)
    if (clash) throw new Error(`Model id collides with existing folder: ${clash.name}`)
  }
  return new Directory(root, name)
}

/** `modelDir` for an id the id rule accepts. Any other names no model's folder and throws: `..`
 *  resolves to the app's documents folder, '' and '.' to the embedders root. */
export function requireModelDir(modelId: string): Directory {
  if (!isValidModelId(modelId)) throw new Error(`${modelId} is not a valid model id`)
  return modelDir(modelId)
}
