import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Lexer, type Token } from 'marked'
import { listFiles } from '../shared/git.ts'
import { splitFrontmatter } from './frontmatter.ts'

interface FileIndex {
  files: Set<string>
  dirs: Set<string>
}

/** The repository as one run sees it: its files, each read and lexed at most once. */
export class Workspace {
  readonly root: string
  readonly files: string[]
  #texts = new Map<string, string>()
  #markdown = new Map<string, Token[]>()
  #index: FileIndex | undefined

  constructor(root: string) {
    this.root = root
    this.files = listFiles(root)
  }

  get index(): FileIndex {
    return (this.#index ??= indexFiles(this.files))
  }

  read(file: string): string {
    let text = this.#texts.get(file)
    if (text === undefined) {
      text = readFileSync(path.join(this.root, file), 'utf8')
      this.#texts.set(file, text)
    }
    return text
  }

  /** The Markdown body of `file`, after any frontmatter. */
  markdown(file: string): Token[] {
    let tokens = this.#markdown.get(file)
    if (tokens === undefined) {
      tokens = Lexer.lex(splitFrontmatter(this.read(file)).body)
      this.#markdown.set(file, tokens)
    }
    return tokens
  }

  readIfExists(file: string): string | null {
    return this.#texts.has(file) || existsSync(path.join(this.root, file)) ? this.read(file) : null
  }
}

function indexFiles(files: string[]): FileIndex {
  const dirs = new Set([''])
  for (const file of files) {
    for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1))
      dirs.add(file.slice(0, i))
  }
  return { files: new Set(files), dirs }
}
