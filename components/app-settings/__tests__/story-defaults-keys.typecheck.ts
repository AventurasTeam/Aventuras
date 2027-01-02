// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. A knob or a pref the settings op
// can't write would be refused at Save, so it fails to compile here instead.
import type { ComposerPrefs } from '@/components/story-settings/composer-prefs'
import type { MemoryKnobsKey } from '@/components/story-settings/memory-knobs'
import type { DefaultStorySettingsKey } from '@/lib/actions'

type Writable<Keys extends DefaultStorySettingsKey> = Keys

export type _MemoryKnobs = Writable<MemoryKnobsKey>
export type _ComposerPrefs = Writable<keyof ComposerPrefs>
