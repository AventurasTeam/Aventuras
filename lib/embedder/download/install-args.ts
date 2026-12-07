// The args' type ties the attestation, the manifest and the license text to one source; this checks
// what it can't: that the file hashes cover exactly the manifest's files. Desktop main checks every
// field again (electron/embedder/downloads.ts); on native this is the only check before the write.
import type { PersistInstallArgs } from '@/components/compounds/embedder-download-dialog-machine'
import type { EmbedderManifestInput } from '@/types/embedder-bridge'

function requireManifestFileHashes(
  files: Readonly<Record<string, string>>,
  manifestFiles: readonly string[],
): void {
  const extra = Object.keys(files).filter((name) => !manifestFiles.includes(name))
  if (extra.length > 0) {
    throw new Error(`Attestation files not in the manifest: ${extra.join(', ')}`)
  }
  const missing = manifestFiles.filter((name) => !Object.hasOwn(files, name))
  if (missing.length > 0) throw new Error(`Attestation has no hash for ${missing.join(', ')}`)
}

// An empty prefix is no prefix: meta.json leaves it out.
function withoutEmptyPrefixes<M extends EmbedderManifestInput>(manifest: M): M {
  const written = { ...manifest }
  if (!written.documentPrefix) delete written.documentPrefix
  if (!written.queryPrefix) delete written.queryPrefix
  return written
}

/** The args as written, empty prefixes dropped; the license hash is the committing side's. */
export function checkInstallArgs(args: PersistInstallArgs): PersistInstallArgs {
  switch (args.source) {
    case 'catalog':
      return { ...args, manifest: withoutEmptyPrefixes(args.manifest) }
    case 'hf-id':
      requireManifestFileHashes(args.attestation.files, args.manifest.files)
      return { ...args, manifest: withoutEmptyPrefixes(args.manifest) }
    case 'custom-import':
      requireManifestFileHashes(args.attestation.files, args.manifest.files)
      return { ...args, manifest: withoutEmptyPrefixes(args.manifest) }
  }
}
