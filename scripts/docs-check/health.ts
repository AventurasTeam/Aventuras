import type { Problem } from '../shared/report.ts'
import { isListed, type Adr } from './adr.ts'
import { EVIDENCE_DIR, README, TAGS_FILE } from './constants.ts'

// Past this many entries a tag's section is too long to scan; its tag should be split.
const SECTION_MAX = 20

export function checkEvidence(files: string[], evidenceLinks: string[], warnings: Problem[]): void {
  for (const file of files.filter((f) => f.startsWith(EVIDENCE_DIR))) {
    const covered = evidenceLinks.some((t) => file === t || file.startsWith(`${t}/`))
    if (!covered) {
      warnings.push({
        file,
        message: 'no ADR links to this evidence; link it or its folder from an ADR, or delete it',
      })
    }
  }
}

export function checkReachability(
  adrs: Adr[],
  anchored: Set<string>,
  warnings: Problem[],
  notices: Problem[],
): void {
  for (const adr of adrs) {
    if (adr.tags.length > 0 || adr.scope.length > 0 || anchored.has(adr.slug)) continue
    if (adr.state === 'active' && !adr.crossCutting) {
      warnings.push({
        file: adr.path,
        message: `no tag, no scope and no ADR(${adr.slug}) anchor, so nothing leads here; tag it, scope it to the directory it governs, or anchor it in the code`,
      })
    } else if (adr.state === 'deprecated') {
      notices.push({
        file: adr.path,
        message:
          'deprecated, and no code anchors it any more; if nothing still follows it, set active: false',
      })
    }
  }
}

export function checkSectionSizes(
  adrs: Adr[],
  tags: Map<string, string>,
  notices: Problem[],
): void {
  const listed = adrs.filter(isListed)
  for (const tag of tags.keys()) {
    const count = listed.filter((a) => a.tags.includes(tag)).length
    if (count > SECTION_MAX) {
      notices.push({
        file: README,
        message: `${tag} lists ${count} decisions, over ${SECTION_MAX}; split it in ${TAGS_FILE}`,
      })
    }
  }
}
