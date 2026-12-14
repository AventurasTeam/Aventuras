# A UI-language proof sets the OS language by hand and restarts the dev server after a locale edit

Slice 7.10 proved its language wiring by hand with a temporary
pseudo-locale (`scripts/pseudo-locale.ts`), and onboarding's Step 1
(Slice 7.13) proves its own the same way. Four things in that run
looked like product bugs or silently did nothing.

## Why

- **`emulator -change-locale` does nothing on a Play image.** The
  emulator applies the locale with `su 0 setprop persist.sys.locale`,
  and the slot AVDs' Google Play images have no `su`. The command
  reports nothing and the device stays in its old language.
- **SIGTERM doesn't stop the packaged app while its boot dialog is
  open.** Main is blocked in `dialog.showErrorBox`, so the
  boot-failure check leaves a process running.
- **Editing a locale file under `pnpm desktop` drops the UI to
  English.** The hot reload re-evaluates `lib/i18n`, which initialises
  a fresh i18next at English, and the screen stays English after the
  edit (observed; why the stored language doesn't come back wasn't
  traced).
- **Metro keeps serving a regenerated locale's old files.** After the
  generator rewrote `locales/<code>/`, a running Metro served the
  previous strings until it restarted.

## How to apply

- On an Android slot AVD, set the language in Settings → System →
  Languages: add it and move it first. Scroll the list, since typing
  in its search crashed Settings. Undo it the same way.
- Stop a packaged app showing its boot dialog with `kill -KILL` on its
  PID.
- After editing or regenerating a locale file, restart `pnpm desktop`
  before rechecking, rather than trusting the hot reload.
