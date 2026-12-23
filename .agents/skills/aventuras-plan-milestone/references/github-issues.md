# Writing GitHub issue bodies

Read this before creating the milestone's GitHub issues, and before changing the body of any issue that exists.

`aventurasbot` links each issue to its Discord thread by editing the body. It appends this:

```markdown
---
[View on Discord](https://discord.com/channels/...)
```

It usually does so within seconds of the issue being created, but it can take an hour or weeks. `gh issue edit --body-file` replaces the whole body, so a second pass that sends your draft again, with the issue numbers filled in, deletes the link. The bot rarely puts a deleted link back.

**Your draft is the source for `gh issue create` only. After that, the source is the live body.** For each edit, one issue at a time:

1. Read the live body right before you write: `gh issue view <n> --json body --jq .body > live.md`. A copy from earlier in the session is a draft too.
2. Change `live.md` in place. To rewrite the whole text, replace everything above the last `---` when `[View on Discord]` follows it, and keep the rest as it is.
3. Write it back at once: `gh issue edit <n> --body-file live.md`.

The bot can still write between steps 1 and 3, so check the whole batch afterwards. This prints each issue whose link was deleted, with the link:

```bash
printf '%s\n' <numbers> | xargs -P 8 -I% gh api graphql -F n=% -f query='
  query($n: Int!) { repository(owner: "AventurasTeam", name: "Aventuras") { issue(number: $n) {
    number body userContentEdits(first: 100) { nodes { editor { login } diff } } } } }' --jq '
  .data.repository.issue | select(.body | contains("[View on Discord]") | not) | .number as $n
  | [.userContentEdits.nodes[] | select(.editor.login == "aventurasbot") | .diff // ""
     | scan("\\[View on Discord\\]\\([^)]*\\)")] | first // empty | "#\($n) \(.)"'
```

Put each printed link back as the footer above, by the same three steps. An issue the bot hasn't reached yet isn't printed and needs nothing: never write a link yourself.
