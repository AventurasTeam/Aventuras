import { describe, expect, it } from 'vitest'
import { readBlobs } from './git.ts'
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
