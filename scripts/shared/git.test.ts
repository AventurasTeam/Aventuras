import { describe, expect, it, vi } from 'vitest'
import { grepFiles, readBlobs } from './git.ts'
import { commit, tempRepo, write } from './test-repo.ts'

describe('readBlobs', () => {
  it('reads each file whole after one with multibyte characters', () => {
    const root = tempRepo('git-')
    write(root, 'a.txt', '— →\n')
    write(root, 'b.txt', 'plain\n')
    commit(root)
    expect(readBlobs(root, ['HEAD:a.txt', 'HEAD:b.txt'])).toEqual(['— →\n', 'plain\n'])
  })

  it('throws on a path the ref does not have', () => {
    const root = tempRepo('git-')
    write(root, 'a.txt', 'a\n')
    commit(root)
    expect(() => readBlobs(root, ['HEAD:gone.txt'])).toThrow('HEAD:gone.txt is not a file')
  })
})

describe('grepFiles', () => {
  it('finds tracked and untracked files, but not ignored or binary ones', () => {
    const root = tempRepo('git-')
    write(root, '.gitignore', 'ignored.txt\n')
    write(root, 'tracked.txt', 'needle\n')
    commit(root)
    write(root, 'untracked.txt', 'needle\n')
    write(root, 'ignored.txt', 'needle\n')
    write(root, 'binary.bin', 'needle\0\n')
    write(root, 'other.txt', 'hay\n')
    expect(grepFiles(root, 'needle').sort()).toEqual(['tracked.txt', 'untracked.txt'])
  })

  it('returns nothing when nothing matches', () => {
    expect(grepFiles(tempRepo('git-'), 'needle')).toEqual([])
  })

  it('ignores a color setting that would decorate file names', () => {
    const root = tempRepo('git-')
    write(root, 'a.txt', 'needle\n')
    vi.stubEnv('GIT_CONFIG_COUNT', '1')
    vi.stubEnv('GIT_CONFIG_KEY_0', 'color.ui')
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'always')
    try {
      expect(grepFiles(root, 'needle')).toEqual(['a.txt'])
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
