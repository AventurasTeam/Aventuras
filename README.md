# Aventuras

Interactive fiction with an AI that remembers. Play a text adventure or write collaboratively,
on desktop and Android, with any LLM provider you like — cloud or running on your own machine.

Aventuras keeps the story straight: chapters are summarized as you play, a lorebook feeds the
right entries into the right scene, an agent tidies that lorebook behind you, and the world
state — who is present, where you are, what you carry — is tracked turn by turn.

## Highlights

- **Two modes** — Adventure, with multiple-choice actions and world tracking; Creative Writing,
  freeform with AI suggestions. First/second/third person, past or present tense.
- **Any provider** — OpenRouter, OpenAI, Anthropic, Google, xAI, Groq, DeepSeek, Mistral, Z.AI,
  NanoGPT, Chutes, Pollinations, NVIDIA NIM, plus local llama.cpp, LM Studio and Ollama.
  Streaming, extended thinking, and per-subsystem **Agent Profiles** so retrieval, classification
  and narration can each use a different model.
- **Memory that scales** — automatic chapter summarization, and a retrieval step that goes and
  finds what the current scene needs from everything that came before.
- **Lorebook** — characters, locations, items, factions, concepts and events, with aliases,
  secrets, keyword and relevance-based injection, SillyTavern import, and an autonomous agent
  that consolidates duplicates and fills gaps.
- **The Vault** — a cross-story library of reusable characters, lorebooks and scenarios, with a
  tool-calling assistant that edits them and shows you a diff before anything lands.
- **Every prompt is editable** — they are Liquid templates, all of them, in an in-app editor.
- **Images** — inline `<pic>` illustrations, scene backgrounds and character portraits, across
  nine backends including local ComfyUI (0.26.0 or later) and A1111.
- **Writing tools** — local grammar checking (Harper/WASM), style analysis for repetition,
  suggestions that match how you write.
- **Yours to keep** — SQLite on your machine, full backup/restore, `.avt` story export, LAN sync
  between devices over QR pairing, and an optional translation layer over the whole app.
- **Story time** — every entry knows when it happens in the story's world. Anchor the moments you
  are sure of, and reconcile the stretches between them when the clock drifts.
- **26 themes**, adjustable text size, dialogue highlighting.

## Guides

- [Story time](guides/story-time.md) — why story time drifts, anchors and reference points,
  timeline anomalies, reconciling a stretch, and a new story's starting time.
- [Prompt packs as folders](guides/prompt-packs-as-folders.md) — keeping a custom prompt pack in
  step with each release through git, and what an exported folder holds.

## Install

Pre-built binaries are on the [Releases](https://github.com/AventurasTeam/Aventuras/releases) page:

| Platform | Download                                                       | Minimum                                                                  |
| -------- | -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Windows  | `Aventuras_vX.Y.Z_x64-setup.exe`                               | Windows 10                                                               |
| macOS    | `Aventuras_vX.Y.Z_x64.dmg` / `_aarch64.dmg`                    | macOS 13.3                                                               |
| Linux    | `Aventuras_vX.Y.Z_amd64.deb` / `.AppImage`, or `_x86_64.rpm`   | WebKitGTK 2.40 for the `.deb` / `.rpm`; the AppImage carries its own, needs glibc 2.35 |
| Android  | `Aventuras_vX.Y.Z.apk`                                         | Android 8, with System WebView 111 or later                              |
| iOS      | `Aventuras_vX.Y.Z_ios-arm64-unsigned.ipa` (sideload; unsigned) | iOS 26                                                                   |

The minimums come from each platform's web engine, OS and runtime requirements. They are derived from documentation and
have not been tested on devices at those versions; see
[docs/development/platform-support.md](docs/development/platform-support.md).

No API keys in config files — providers are set up in the app, under Settings → API Settings.

## Build from source

Requires the Node.js version in [`.nvmrc`](.nvmrc), Rust through [rustup](https://rustup.rs/), which
installs the version in [`rust-toolchain.toml`](rust-toolchain.toml) by itself, (for Android) the
Android SDK, NDK r27d and JDK 21–24, and (for iOS) a Mac with Xcode.

```bash
git clone https://github.com/AventurasTeam/Aventuras.git
cd Aventuras
npm install
npx tauri dev
```

| Script              | Does                                                               |
| ------------------- | ------------------------------------------------------------------ |
| `npm run dev`       | Vite dev server (frontend only)                                    |
| `npx tauri dev`     | full app, with hot reload                                          |
| `npm run build`     | production build                                                   |
| `npm run check`     | type checking (`svelte-check`)                                     |
| `npm test`          | `test:ts` (Vitest) and `test:rust` (`cargo test`)                  |
| `npm run preflight` | every check of our own code a pull request has to pass             |
| `npm run lint`      | `lint:ts` (ESLint) and `lint:rust` (rustfmt, Clippy); `:fix` fixes |
| `npm run format`    | Prettier                                                           |

Desktop builds are `npx tauri build`; Android and iOS are documented in
[docs/development/release.md](docs/development/release.md). iOS produces an **unsigned**
device `.ipa` (no Apple certificates or signing secrets).

## Tech stack

TypeScript (strict) · SvelteKit 3 · Svelte 5 runes · Tauri 2 (Rust) · Tailwind + bits-ui ·
SQLite (`tauri-plugin-sql` / `sqlx`) · Vercel AI SDK · LiquidJS · CodeMirror 6 · Zod ·
Harper.js (WASM) · Vitest

## Contributing

Start with [AGENTS.md](AGENTS.md), the working rules for people and coding agents alike.
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) maps the code, [docs/README.md](docs/README.md) indexes
the decisions that span areas, and [docs/development](docs/development/README.md) lists the
development rules. Every PR into `master` has to pass the docs, migration, TypeScript and Rust checks.

## Acknowledgments

[Tauri](https://tauri.app/) · [SvelteKit](https://kit.svelte.dev/) ·
[OpenRouter](https://openrouter.ai/) · [Harper](https://writewithharper.com/) ·
[Lucide](https://lucide.dev/)

## License

AGPL-3.0
