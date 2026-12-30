// Platform-free Hugging Face model-card fetch for both drivers, live at the pinned revision with
// no cached-license substitution (docs/memory/model-management.md → License attestation).
import type {
  CardSource,
  LicenseKind,
  ModelMeta,
} from '@/components/compounds/embedder-download-dialog-machine'
import { isJsonObject } from '@/lib/json-object'
import { messageOf } from '@/lib/thrown'

import { modelMetaFromCatalogEntry } from './catalog-files'
import { HfStatusError } from './failure'
import { hfRequest, type HfRequest } from './hf-request'

const HF_ORIGIN = 'https://huggingface.co'

// HF-staff mirror of choosealicense.com; standard HF license tags map 1:1 to
// markdown/<tag>.md. Pinned like model revisions — attested license text must
// not drift under us. Proprietary tags (e.g. `gemma`) are absent → 404 →
// model-card fallback.
const LICENSE_DATASET_PATH = 'datasets/choosealicense/licenses'
const LICENSE_DATASET_REVISION = '20edaed2b9e7dccd366d0654d4536fb377850680'
// A tag is the repo owner's own text: a path or a query in one would put a file of their choosing
// in the license's place.
const STANDARD_LICENSE_TAG = /^[a-z0-9][a-z0-9.-]*$/i

// An HfStatusError keeps its status for the dialog; anything else reads as an unreachable source.
async function requestFrom<T>(source: string, url: string, request: HfRequest<T>): Promise<T> {
  try {
    return await hfRequest(fetch, url, request)
  } catch (error) {
    if (error instanceof HfStatusError) throw error
    throw new Error(`Couldn't reach the ${source}: ${messageOf(error)}`)
  }
}

type CardLicense = { id: string; displayName: string; link?: string }

// HF accepts a list of license tags; the first is the one the card leads with.
function licenseTag(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  return ''
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i

// A card may name a file in its repo (`license_link: LICENSE`); that opens at the pinned revision.
// Any other link is passed on as written, so the dialog's scheme check still refuses what it must.
function licenseLinkUrl(link: string, id: string, revision: string): string {
  if (URL_SCHEME.test(link) || link.startsWith('//')) return link
  const segments = link.replace(/^\.?\/+/, '').split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return link
  return `${HF_ORIGIN}/${id}/blob/${revision}/${segments.map(encodeURIComponent).join('/')}`
}

type CardData = { license?: unknown; license_name?: unknown; license_link?: unknown }

async function fetchCardLicense(id: string, revision: string): Promise<CardLicense> {
  const url = `${HF_ORIGIN}/api/models/${id}/revision/${revision}`
  const card = await requestFrom<CardData>('model source', url, {
    read: async (res) => {
      // Checked inside `read`, so the helper logs a body that isn't an object.
      const body: unknown = await res.json()
      if (!isJsonObject(body)) {
        throw new Error('Hugging Face returned model-card metadata that is not an object')
      }
      return (body.cardData as CardData | null | undefined) ?? {}
    },
    refusalMessage: ({ status, statusText }) =>
      `Model-card metadata fetch failed: ${status} ${statusText}`,
  })
  const licenseId = licenseTag(card.license)
  const licenseName = optionalString(card.license_name)
  const link = optionalString(card.license_link)
  return {
    // `license: other` is HF's escape hatch: the real name/link live in
    // license_name / license_link on the card itself.
    displayName: licenseId === 'other' && licenseName ? licenseName : licenseId,
    id: licenseId,
    ...(link ? { link: licenseLinkUrl(link, id, revision) } : {}),
  }
}

function stripFrontmatter(markdown: string): string {
  if (!markdown.startsWith('---')) return markdown.trim()
  const closingIndex = markdown.indexOf('\n---', 3)
  if (closingIndex === -1) return markdown.trim()
  const bodyStart = markdown.indexOf('\n', closingIndex + 4)
  return (bodyStart === -1 ? '' : markdown.slice(bodyStart + 1)).trim()
}

function parseFrontmatterTitle(markdown: string): string | null {
  if (!markdown.startsWith('---')) return null
  const closingIndex = markdown.indexOf('\n---', 3)
  if (closingIndex === -1) return null
  const match = markdown.slice(0, closingIndex).match(/^title:\s*(.+)$/m)
  return match ? match[1].trim() : null
}

// Returns null when the tag has no standard text (proprietary tags 404 here —
// the model-card fallback path). Network failures and non-404 errors throw:
// silently swapping the model card in for a license that does have standard
// text would corrupt the attestation.
async function fetchStandardLicenseText(
  licenseId: string,
): Promise<{ title: string; text: string } | null> {
  if (licenseId === 'other' || !STANDARD_LICENSE_TAG.test(licenseId)) return null
  const url = `${HF_ORIGIN}/${LICENSE_DATASET_PATH}/raw/${LICENSE_DATASET_REVISION}/markdown/${licenseId}.md`
  return requestFrom('license source', url, {
    read: async (res) => {
      const raw = await res.text()
      return { title: parseFrontmatterTitle(raw) ?? licenseId, text: stripFrontmatter(raw) }
    },
    answers: { 404: null },
    refusalMessage: ({ status, statusText }) =>
      `License text fetch failed: ${status} ${statusText}`,
  })
}

// A repo with no README has an empty card: the license dialog still renders, with the no-license copy.
async function fetchModelCardText(id: string, revision: string): Promise<string> {
  return requestFrom('model source', `${HF_ORIGIN}/${id}/raw/${revision}/README.md`, {
    read: async (res) => stripFrontmatter(await res.text()),
    answers: { 404: '' },
    refusalMessage: ({ status, statusText }) =>
      `Model card README fetch failed: ${status} ${statusText}`,
  })
}

function cardTarget(source: CardSource): { id: string; revision: string; meta: ModelMeta } {
  if (source.kind === 'catalog') {
    const { entry } = source
    return { id: entry.id, revision: entry.revision, meta: modelMetaFromCatalogEntry(entry) }
  }
  return {
    id: source.id,
    revision: source.revision,
    meta: {
      displayName: source.id,
      source: source.sourceUrl,
      revision: source.revision,
      sizeBytes: source.sizeBytes,
      fileCount: source.fileCount,
    },
  }
}

/** A fetched card as the license step shows it; `licenseLink` only on a model-card license. */
export type ModelCardResult = {
  meta: ModelMeta
  licenseText: string
  licenseName: string
  licenseKind: LicenseKind
  licenseLink?: string
}

export async function fetchModelCard(source: CardSource): Promise<ModelCardResult> {
  const { id, revision, meta } = cardTarget(source)

  const [cardLicense, modelCardText] = await Promise.all([
    fetchCardLicense(id, revision),
    fetchModelCardText(id, revision),
  ])

  const standard = await fetchStandardLicenseText(cardLicense.id)
  if (standard) {
    return {
      meta,
      licenseKind: 'license',
      licenseName: standard.title,
      licenseText: standard.text,
    }
  }
  return {
    meta,
    licenseKind: 'model-card',
    licenseName: cardLicense.displayName,
    licenseText: modelCardText,
    ...(cardLicense.link ? { licenseLink: cardLicense.link } : {}),
  }
}
