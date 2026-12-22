# CodeRabbit's result

Read this when you need to know whether CodeRabbit reviewed a PR's head, and what to do when it didn't.

`gh pr checks` never says why CodeRabbit skipped a head, and GitHub lets a PR merge without its review. Read its result line instead:

```bash
gh api "repos/AventurasTeam/Aventuras/commits/refs/pull/<n>/head/check-runs?check_name=CodeRabbit" --jq '.check_runs[].output.summary // "no result yet" | split("\n")[0]'
```

For an earlier head, put its sha in place of `refs/pull/<n>/head`. The line carries a prefix such as `Result: Success - `, so match on the text after it.

| The line says | Does the head count as reviewed? | If you own the PR, do this |
| --- | --- | --- |
| `Review completed`, `CodeRabbit review finished.` or `Already reviewed the last commit` | Yes | Handle its comments |
| `Path filters excluded N files` or `No files to review` | Yes, if everything pushed since the last reviewed head is under `docs/**` or came in by a merge, or the PR never held anything else | If it doesn't count, comment `@coderabbitai review` once; if that changes nothing, ask |
| `Review rate limited` | No | Comment `@coderabbitai review`; its PR comment or a reply then names the wait. Wait it out and comment again |
| `Review paused`, `Review skipped` or `Cancelled` | No | Comment `@coderabbitai review` once; if that changes nothing, ask |
| `Review in progress` or `no result yet` | Not yet | Wait |

**Its reply can count too.** When it answers `No files to review` to an `@coderabbitai review` posted after the last push, treat that as the second row, whatever the line says. This happens after merging a lower branch up.

**Wait on the line, not for a posted review:** a review with no findings posts none.
