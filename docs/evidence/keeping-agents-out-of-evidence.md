# Keeping agents out of docs/evidence

Why `docs/evidence/` is listed in `.ignore` and has no hook or instruction file guarding it, and how
each claim was established. The intent is in
[decision-records](../decisions/2026-10-12-decision-records.md): evidence is reached through the ADR
that links it, not by exploring the folder.

The problem is volume, not secrecy. Evidence is raw material (logs, benchmarks, probe output). An
agent that greps or lists its way into the folder pulls that text into context for no benefit, and
the folder only grows. Decisions are different: `docs/decisions/` files are short and carry a
one-line `summary`, so a search that finds them is useful and the folder is left alone.

## Measured

Everything here ran on Claude Code 2.1.332 (Windows, 2026-11-28), in fresh headless `claude -p`
sessions from the repository root with one tool allowed through `--allowedTools`. One run per probe.
Setup, results and the method's limits are in
[nested-agents-md-loading](nested-agents-md-loading.md); the short version:

- A nested `AGENTS.md` loads only when the Read tool opens a file at or below its directory, and a
  subagent that Reads gets it for itself. Grep, Glob, Bash `ls`, `grep -r` and `cat` do not load it.
- So an instruction file in `docs/evidence/` cannot warn an agent that is about to search or list
  the folder. It could only steer one that has already opened a file there.

### `.ignore`

A ripgrep `.ignore` file at the repository root listing a throwaway probe directory. Each probe was
a Grep or Glob call looking for a needle string in a file inside it.

| Probe                                                 | Directory hidden? |
| ----------------------------------------------------- | ----------------- |
| Grep tool over `docs/`                                | Yes               |
| Grep tool with `path` set to the ignored directory    | No                |
| Glob tool with a pattern inside the ignored directory | No                |

The Grep pair was repeated against the real `docs/evidence/` with the repository's `.ignore` in
place: a Grep over `docs/` returned nothing, and a Grep with `path` set to `docs/evidence` found the
file.

So a keyword search that sweeps the repository skips the folder, and a search aimed at it still
works. That is the intended split between exploring and reaching evidence by reference. Glob, `ls`
and `find` are not covered.

The results are one run each. The negatives were read from the model's own list of loaded
instruction files and from the absence of the canary word in its reply; the model's list alone would
not be proof.

## From the documentation, not run

These shaped the choice, and none was exercised here. Each is a statement in the Claude Code docs.

- A `Read(path)` deny rule covers the Read tool, and the Grep and Glob tools on a best-effort basis.
  A Bash `grep -r` over a directory that contains denied files still returns them, and the deny
  blocks a deliberate Read of a linked file too
  ([permissions](https://code.claude.com/docs/en/permissions),
  [large codebases](https://code.claude.com/docs/en/large-codebases#block-reads-of-generated-and-vendored-code)).
- A `PreToolUse` hook can deny a call in every permission mode, so it could allow a Read of one
  exact path and refuse searches and listings of the folder
  ([hooks](https://code.claude.com/docs/en/hooks#pretooluse-decision-control)). It is Claude Code
  only, and matching a Bash command is best effort. Not built; revisit if `.ignore` proves too weak.
- The built-in Explore and Plan subagents start without `CLAUDE.md`
  ([features overview](https://code.claude.com/docs/en/features-overview#understand-how-features-load)),
  so prose in the root instruction file does not reliably reach the agents that explore most. That
  is why the guard is mechanical rather than a rule in `AGENTS.md`.
- Glob does not respect `.gitignore` by default and Grep does
  ([tools reference](https://code.claude.com/docs/en/tools-reference#glob-tool-behavior)). The
  `.ignore` probe above is the check that Grep also honors a ripgrep `.ignore` file, which that page
  does not say.

## Costs and gaps

- `.ignore` is a ripgrep convention, so it also hides `docs/evidence/` from other tools that read
  it, such as an editor's project search. `rg -uu` and a direct `path` still reach it.
- It does not stop a determined or confused agent: Glob, `ls`, `find` and a Grep aimed at the folder
  all see it.
- A size limit on evidence files was considered and not adopted. It bounds the cost of one stray
  read and prevents nothing, and the existing evidence files are a few KB.
- `docs/development/release-evidence.md` and `platform-support-evidence.md` sit outside
  `docs/evidence/`, so neither `.ignore` nor the "an ADR must link it" check covers them. Moving
  them needs ADRs for the release and platform rules first, or `docs-check` warns about unlinked
  evidence.
