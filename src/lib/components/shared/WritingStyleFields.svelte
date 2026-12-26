<script lang="ts">
  import * as RadioGroup from '#lib/components/ui/radio-group/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import { Switch } from '#lib/components/ui/switch/index.ts'
  import { Eye, AlignLeft, Repeat, Feather } from '@lucide/svelte'
  import NarrativeVoiceFields from './NarrativeVoiceFields.svelte'
  import { IMAGE_GENERATION_MODES } from '#lib/utils/storySettings.ts'
  import type {
    POV,
    Tense,
    TargetLength,
    ImageGenerationMode,
    NarratorReinforcement,
  } from '#lib/types/index.ts'

  interface Props {
    selectedPOV: POV
    selectedTense: Tense
    tone: string
    visualProseMode: boolean
    /** Standard image slot is usable — gates the image mode choice. */
    imageGenerationEnabled: boolean
    /** Background slot is usable. Defaults to `imageGenerationEnabled`. */
    backgroundImagesAvailable?: boolean
    /** Portrait or reference slot is usable. Defaults to `imageGenerationEnabled`. */
    portraitReferenceAvailable?: boolean
    /** `null` when the story holds no valid mode: nothing is selected and it runs as Text Only. */
    imageGenerationMode: ImageGenerationMode | null
    backgroundImagesEnabled: boolean
    referenceMode: boolean
    targetLength?: TargetLength
    /** Set to disable the length control, e.g. prompts that never reference it. */
    targetLengthDisabledReason?: string
    narratorReinforcement?: NarratorReinforcement
    /** Set to disable the reinforcement control, e.g. prompts that never reference it. */
    narratorReinforcementDisabledReason?: string
    /** The Style Reviewer's status for this story; the section is left out without one. */
    styleReview?: { line: string; warning: boolean }
    onPOVChange: (v: POV) => void
    onTenseChange: (v: Tense) => void
    onToneChange: (v: string) => void
    onVisualProseModeChange: (v: boolean) => void
    onImageGenerationModeChange: (v: ImageGenerationMode) => void
    onBackgroundImagesEnabledChange: (v: boolean) => void
    onReferenceModeChange: (v: boolean) => void
    onTargetLengthChange?: (v: TargetLength) => void
    onNarratorReinforcementChange?: (v: NarratorReinforcement) => void
    disabledFields?: {
      pov?: boolean
      tense?: boolean
      visualProseMode?: boolean
    }
    disabledReason?: string
    /** Overrides `disabledReason` for perspective and tense. */
    voiceDisabledReason?: string
  }

  let {
    selectedPOV,
    selectedTense,
    tone,
    visualProseMode,
    imageGenerationEnabled,
    backgroundImagesAvailable,
    portraitReferenceAvailable,
    imageGenerationMode,
    backgroundImagesEnabled,
    referenceMode,
    targetLength = 'dynamic',
    targetLengthDisabledReason,
    narratorReinforcement = 'full',
    narratorReinforcementDisabledReason,
    onPOVChange,
    onTenseChange,
    onToneChange,
    onVisualProseModeChange,
    onImageGenerationModeChange,
    onBackgroundImagesEnabledChange,
    onReferenceModeChange,
    onTargetLengthChange,
    onNarratorReinforcementChange,
    styleReview,
    disabledFields,
    disabledReason,
    voiceDisabledReason,
  }: Props = $props()

  const IMAGE_MODE_TEXT: Record<ImageGenerationMode, { label: string; description: string }> = {
    none: {
      label: 'Text Only',
      description: 'Pure text adventure. No images will be generated.',
    },
    agentic: {
      label: 'Agent Mode',
      description: 'AI decides when to generate images based on the story.',
    },
    inline: {
      label: 'Inline Mode',
      description: 'Images are embedded directly in the text flow.',
    },
  }
  const IMAGE_MODES = IMAGE_GENERATION_MODES.map((value) => ({ value, ...IMAGE_MODE_TEXT[value] }))

  const backgroundAvailable = $derived(backgroundImagesAvailable ?? imageGenerationEnabled)
  const portraitAvailable = $derived(portraitReferenceAvailable ?? imageGenerationEnabled)

  // An unconfigured option can still be turned off, never on: the current selection stays
  // reachable so a story set up on another machine isn't stuck with it.
  function modeLocked(value: ImageGenerationMode): boolean {
    return !imageGenerationEnabled && value !== 'none' && value !== imageGenerationMode
  }
  const imageProfileMissing = $derived(
    !imageGenerationEnabled || !backgroundAvailable || !portraitAvailable,
  )

  // Names only: what each length asks for is up to the story's prompt pack, so no paragraph
  // count shown here could be relied on.
  const lengthOptions: { id: TargetLength; label: string }[] = [
    { id: 'dynamic', label: 'Dynamic' },
    { id: 'short', label: 'Short' },
    { id: 'medium', label: 'Medium' },
    { id: 'long', label: 'Long' },
  ]
  // Comes off disk, where the column is untyped text.
  const selectedLength = $derived<TargetLength>(
    lengthOptions.some((option) => option.id === targetLength) ? targetLength : 'dynamic',
  )

  // The prompt pack decides what each level actually sends, so these describe the shipped
  // text rather than a guarantee.
  const REINFORCEMENT_OPTIONS: {
    id: NarratorReinforcement
    label: string
    short: string
    long: string
  }[] = [
    {
      id: 'full',
      label: 'Full',
      short: 'Role + rules',
      long: 'As shipped: repeats the narrator role, point of view, tense and the agency rules ahead of every turn.',
    },
    {
      id: 'minimal',
      label: 'Minimal',
      short: 'Role only',
      long: 'As shipped: names the narrator and player roles and nothing else.',
    },
    {
      id: 'none',
      label: 'None',
      short: 'Nothing',
      long: 'As shipped: sends nothing ahead of the story, leaving the system prompt to carry the rules.',
    },
  ]
  const selectedReinforcement = $derived(
    REINFORCEMENT_OPTIONS.find((o) => o.id === narratorReinforcement) ?? REINFORCEMENT_OPTIONS[0],
  )
</script>

<div class="space-y-4">
  <NarrativeVoiceFields
    {selectedPOV}
    {selectedTense}
    {onPOVChange}
    {onTenseChange}
    disabled={disabledFields}
    reasons={{
      pov: voiceDisabledReason ?? disabledReason,
      tense: voiceDisabledReason ?? disabledReason,
    }}
  />

  <!-- Tone -->
  <section class="space-y-2 pt-1">
    <div class="grid w-full items-center gap-2">
      <Input
        label="Narrative Tone"
        id="tone"
        value={tone}
        oninput={(e) => onToneChange(e.currentTarget.value)}
        placeholder="e.g. Dark and gritty, Whimsical, Clinical"
      />
    </div>
    <div class="flex flex-wrap gap-2">
      {#each ['Dark Fantasy', 'High Adventure', 'Cozy', 'Horror', 'Cyberpunk', 'Mystery'] as t, i (i)}
        <Button variant="outline" size="sm" class="h-7 text-xs" onclick={() => onToneChange(t)}>
          {t}
        </Button>
      {/each}
    </div>
  </section>

  <!-- Response Length -->
  {#if onTargetLengthChange}
    {@const lengthDisabled = !!targetLengthDisabledReason}
    <section class="space-y-2 pt-1">
      <Label class="flex items-center gap-2 text-base font-semibold">
        <AlignLeft class="h-4 w-4" />
        Response Length
      </Label>
      <RadioGroup.Root
        value={selectedLength}
        onValueChange={(v) => onTargetLengthChange?.(v as TargetLength)}
        disabled={lengthDisabled}
        class="grid-cols-2 sm:grid-cols-4"
      >
        {#each lengthOptions as item (item.id)}
          <RadioGroup.Card value={item.id}>
            {item.label}
          </RadioGroup.Card>
        {/each}
      </RadioGroup.Root>
      <p
        class="min-h-[1.25rem] text-xs {lengthDisabled
          ? 'text-amber-500'
          : 'text-muted-foreground'}"
      >
        {targetLengthDisabledReason ?? "The story's prompt pack decides what each length means."}
      </p>
    </section>
  {/if}

  <!-- Narrator Reinforcement -->
  {#if onNarratorReinforcementChange}
    {@const reinforcementDisabled = !!narratorReinforcementDisabledReason}
    <section class="space-y-2 pt-1">
      <Label class="flex items-center gap-2 text-base font-semibold">
        <Repeat class="h-4 w-4" />
        Narrator Reinforcement
      </Label>
      <RadioGroup.Root
        value={narratorReinforcement}
        onValueChange={(v) => onNarratorReinforcementChange?.(v as NarratorReinforcement)}
        disabled={reinforcementDisabled}
        class="grid-cols-3"
      >
        {#each REINFORCEMENT_OPTIONS as item (item.id)}
          <RadioGroup.Card value={item.id}>
            {item.label}
            <span class="text-muted-foreground text-xs">{item.short}</span>
          </RadioGroup.Card>
        {/each}
      </RadioGroup.Root>
      <p
        class="min-h-[1.25rem] text-xs {reinforcementDisabled
          ? 'text-amber-500'
          : 'text-muted-foreground'}"
      >
        {narratorReinforcementDisabledReason ?? selectedReinforcement.long}
      </p>
    </section>
  {/if}

  <!-- Style Review -->
  {#if styleReview}
    <section class="space-y-2 pt-1">
      <Label class="flex items-center gap-2 text-base font-semibold">
        <Feather class="h-4 w-4" />
        Style Review
      </Label>
      <p class="text-xs {styleReview.warning ? 'text-amber-500' : 'text-muted-foreground'}">
        {styleReview.line}
      </p>
    </section>
  {/if}

  <!-- Visuals Configuration -->
  <section class="space-y-2 pt-1">
    <Label class="flex items-center gap-2 text-base font-semibold">
      <Eye class="h-4 w-4" />
      Visual Experience
    </Label>

    {#if imageProfileMissing}
      <p class="text-muted-foreground text-xs">
        Options without a configured image profile can only be turned off. Set one up in Settings →
        Images.
      </p>
    {/if}

    <RadioGroup.Root
      value={imageGenerationMode ?? ''}
      onValueChange={(v) => onImageGenerationModeChange(v as ImageGenerationMode)}
      class="grid-cols-1 gap-4 md:grid-cols-3"
    >
      {#each IMAGE_MODES as option (option.value)}
        <RadioGroup.Card
          value={option.value}
          disabled={modeLocked(option.value)}
          class="items-stretch justify-between rounded-xl p-4 text-left"
        >
          <span class="mb-2 font-semibold">{option.label}</span>
          <span class="text-muted-foreground text-xs font-normal">{option.description}</span>
        </RadioGroup.Card>
      {/each}
    </RadioGroup.Root>

    {#if imageGenerationMode === null}
      <p class="text-muted-foreground text-xs">
        This story has no image mode set, or its saved mode isn't recognized. It runs as Text Only
        until you choose one.
      </p>
    {/if}

    <!-- Extra Image Toggles -->
    <div class="grid grid-cols-1 gap-4 pt-2 md:grid-cols-2">
      <div
        class="flex items-center space-x-2"
        class:opacity-50={!backgroundAvailable && !backgroundImagesEnabled}
      >
        <Switch
          id="bg-images"
          checked={backgroundImagesEnabled}
          disabled={!backgroundAvailable && !backgroundImagesEnabled}
          onCheckedChange={onBackgroundImagesEnabledChange}
        />
        <div class="grid gap-1.5 leading-none">
          <Label for="bg-images">Background Images</Label>
          <p class="text-muted-foreground text-xs">
            Generate immersive background images for scenes.
          </p>
        </div>
      </div>

      <div
        class="flex items-center space-x-2"
        class:opacity-50={!portraitAvailable && !referenceMode}
      >
        <Switch
          id="reference-mode"
          checked={referenceMode}
          disabled={!portraitAvailable && !referenceMode}
          onCheckedChange={onReferenceModeChange}
        />
        <div class="grid gap-1.5 leading-none">
          <Label for="reference-mode">Portrait Reference Mode</Label>
          <p class="text-muted-foreground text-xs">Use character portraits as visual references.</p>
        </div>
      </div>
    </div>
  </section>

  <!-- Visual Prose Styling -->
  <section class="space-y-2 pt-1">
    <div
      class="flex items-center space-x-2 py-4"
      class:opacity-50={disabledFields?.visualProseMode}
      class:pointer-events-none={disabledFields?.visualProseMode}
    >
      <Switch
        id="visual-prose"
        checked={visualProseMode}
        onCheckedChange={onVisualProseModeChange}
        disabled={disabledFields?.visualProseMode}
      />
      <div class="grid gap-1.5 leading-none">
        <Label for="visual-prose">Visual Prose Styling</Label>
        <p class="text-muted-foreground text-xs">
          Enable rich text formatting (colors, fonts) for dialogue and actions.
        </p>
        {#if disabledFields?.visualProseMode && disabledReason}
          <p class="text-muted-foreground/70 text-xs italic">{disabledReason}</p>
        {/if}
      </div>
    </div>
  </section>
</div>
