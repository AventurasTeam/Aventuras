// Both drivers check that the attestation's source is the manifest's, that a license text comes with
// every source but a custom import, and that the file hashes cover exactly the manifest's files.
// Desktop main checks all of that again and more (electron/embedder/downloads.ts); on native this is
// the only check before the folder is written.
import type { PersistInstallArgs } from '@/components/compounds/embedder-download-dialog-machine'
import type { EmbedderAttestationRequest, EmbedderManifestInput } from '@/types/embedder-bridge'

export type CheckedInstallArgs = {
  licenseText: string | null
  attestation: EmbedderAttestationRequest
  manifest: EmbedderManifestInput
}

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
function withoutEmptyPrefixes({
  documentPrefix,
  queryPrefix,
  ...rest
}: EmbedderManifestInput): EmbedderManifestInput {
  return {
    ...rest,
    ...(documentPrefix ? { documentPrefix } : {}),
    ...(queryPrefix ? { queryPrefix } : {}),
  }
}

/** The args as written, empty prefixes dropped; the license hash is the committing side's. */
export function checkInstallArgs({
  licenseText,
  attestation,
  manifest,
}: PersistInstallArgs): CheckedInstallArgs {
  if (attestation.source !== manifest.source) {
    throw new Error(
      `Attestation source ${attestation.source} doesn't match manifest source ${manifest.source}`,
    )
  }
  const written = withoutEmptyPrefixes(manifest)
  if (attestation.source === 'custom-import') {
    if (licenseText !== null) throw new Error('A custom import records no license text')
    requireManifestFileHashes(attestation.files, manifest.files)
    return { licenseText, attestation, manifest: written }
  }
  if (licenseText === null) {
    throw new Error(`A ${attestation.source} install needs the license text the user accepted`)
  }
  if (attestation.source === 'hf-id') {
    requireManifestFileHashes(attestation.files, manifest.files)
  }
  return { licenseText, attestation, manifest: written }
}
