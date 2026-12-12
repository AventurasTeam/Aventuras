# Nested AGENTS.md loading in Claude Code

What triggers Claude Code to load an `AGENTS.md` below the repository root, observed on Claude Code
2.1.332 (Windows, branch `docs/updates`, 2026-11-28). It backs the scoped blocks in
[decision-records](../decisions/2026-10-12-decision-records.md): a directory's `AGENTS.md` only
reaches an agent when something opens a file there.

The Claude Code docs describe lazy loading for a nested `CLAUDE.md`
([memory](https://code.claude.com/docs/en/memory#choose-where-to-put-claude-md-files)) and are
silent on a nested `AGENTS.md`, so this was measured rather than assumed.

## Method

Each probe is a fresh headless `claude -p` session started in the repository root, with only the
tool under test allowed (`--allowedTools`). A canary `AGENTS.md` sits in a directory the session has
not touched, and the prompt asks the model to list the instruction files in its context. A canary
tells the model to end every reply with a unique word, so a load shows up in the reply as well as in
the list. The canary files were untracked and deleted after the run, and `git status` was clean.

A scratch directory outside the repository does not work: the root `AGENTS.md` itself was not loaded
there (an untrusted project folder), so a negative result would prove nothing. Run the probes inside
the repository.

## Results

| Probe                                                                                                                                                        | Nested file loaded?                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Read a file in a subdirectory of a directory holding an `AGENTS.md` (`src/lib/services/ai/image/providers/baseUrls.ts`, with files in `ai/` and `ai/image/`) | Yes, and every `AGENTS.md` on the path loaded (both) |
| Read a file in a subdirectory of a directory holding an `AGENTS.md` (`docs/probe/deep/file.txt`)                                                             | Yes                                                  |
| Read an unrelated file in `docs/` (control)                                                                                                                  | No                                                   |
| Grep tool over the directory                                                                                                                                 | No                                                   |
| Glob tool over the directory                                                                                                                                 | No                                                   |
| Bash `ls` and `grep -r` over the directory                                                                                                                   | No                                                   |
| Bash `cat` of a file in the directory                                                                                                                        | No                                                   |
| Explore subagent that Reads a file in the directory                                                                                                          | Yes, in the subagent's context only                  |

The nested file arrives as hook-style additional context after the Read result, not at session
start.

## What it means

- Only the Read tool triggers a load. Enumerating or searching a directory, and `cat`, do not, so an
  `AGENTS.md` placed in a folder cannot warn an agent that is about to grep or list it. It can only
  steer what the agent does after it has already opened a file there.
- A Grep match returns file content with no `AGENTS.md` attached. Evidence text found that way
  enters context without the folder's rules.
- A subagent that Reads a file there loads the nested file for itself, not for its parent.

Hiding a directory from search, as a way to keep agents out, is covered in
[keeping-agents-out-of-evidence](keeping-agents-out-of-evidence.md).
