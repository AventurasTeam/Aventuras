# The browser's undo replays old steps over a text the app wrote

**Symptom.** On web and desktop, clear a field that holds `1800` with
Backspace, type `700`, press Discard and then Ctrl+Z three times: it holds
`18001800`, as an unsaved change. Every controlled field did it.

**Why.** Chromium keeps a field's undo steps when script sets its
`value`, and replays them by position over whatever the field holds by
then. A deletion's step puts its characters back in, into a text they were
never deleted from. The replay fires `input`, so React and the host take it
for typing. No API reads or clears the steps.

**The fix.** `components/ui/undo-steps.ts`, called by the web half of the
text sync (`controlled-text-sync.ts`): when the text that React writes is
not the one the field's last `input` left, the app wrote it, and the steps
go with it. Measured in Chromium 147 with real keys:

- **An `<input>`** drops them when its `type` changes, so it goes away and
  back. Focus and selection stay.
- **A `<textarea>`** drops them when it leaves the document. That takes its
  focus, so one that has it is put back in place only after its blur.
- **Not enough:** hiding, disabling or setting `defaultValue`. With
  `document.execCommand('insertText')` the write becomes a step of its
  own, but it needs the focus in each field and reads as typing.

**Limits.**

- A focused `<textarea>` the app rewrites, the composer cleared by a send
  among them, keeps its old steps until it loses the focus.
- A host that changes or refuses a key drops the steps with it.

**How to apply.** Text fields go through `Input` / `Textarea`; `TagInput`
holds a raw `TextInput`, so it calls the hook itself. Neither a story's own
`userEvent` nor a jsdom test shows the fault: their keys never reach the
undo stack. It takes a real keyboard: Playwright's
(`e2e/tests/story-settings-edit-info.spec.ts`), or the one of
`vitest/browser` in a story (`tag-input.stories.tsx`).
