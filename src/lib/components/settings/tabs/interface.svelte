<script lang="ts">
  import { onMount } from 'svelte'
  import { settings, STORY_WIDTH_OPTIONS } from '#lib/stores/settings.svelte.ts'
  import { ui } from '#lib/stores/ui.svelte.ts'
  import { database } from '#lib/services/database.ts'
  import { grammarService } from '#lib/services/grammar.ts'
  import { THEMES } from '../../../../themes/themes'
  import {
    CUSTOM_COLORS,
    CUSTOM_THEME_ID,
    cssColorToHex,
    type CustomColorName,
  } from '../../../../themes/customTheme'
  import { open } from '@tauri-apps/plugin-dialog'
  import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs'
  import { resolveSaveTarget } from '#lib/services/exportTarget.ts'
  import { openFilters } from '#lib/utils/dialogFilters.ts'
  import { errMessage } from '#lib/utils/error.ts'
  import { Switch } from '#lib/components/ui/switch/index.ts'
  import { Slider } from '#lib/components/ui/slider/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import * as Select from '#lib/components/ui/select/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import { Badge } from '#lib/components/ui/badge/index.ts'
  import { ScrollArea } from '#lib/components/ui/scroll-area/index.ts'
  import ColorPicker from '#lib/components/shared/ColorPicker.svelte'
  import { Separator } from '#lib/components/ui/separator/index.ts'
  import { cn } from '#lib/utils/cn.ts'
  import { getSupportedLanguages } from '#lib/services/ai/utils/TranslationService.ts'
  import { updaterService, UpdateError } from '#lib/services/updater.ts'
  import { updateNotifier } from '#lib/stores/updateNotifier.svelte.ts'
  import { isAndroid } from '#lib/utils/platform.ts'
  import { RefreshCw, Loader2, Languages, Plus, X, Trash2 } from '@lucide/svelte'

  const showIncognitoKeyboard = isAndroid()

  /**
   * What the swatch and the preview should show. An empty stored colour means "the
   * theme's accent", so resolve it from CSS rather than showing an empty swatch.
   * Reading `theme` and the custom sheet keeps this in step with a theme or Primary change.
   */
  const effectiveDialogueColor = $derived.by(() => {
    const stored = settings.uiSettings.dialogueColor
    if (stored) return stored
    void settings.uiSettings.theme
    void settings.uiSettings.customThemeCss
    if (typeof document === 'undefined') return '#888888'
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue('--text-accent')
      .trim()
    return accent || '#888888'
  })

  /** The Custom theme's colours as the app resolves them, so unset ones show the theme's own. */
  const customColors = $derived.by(() => {
    void settings.uiSettings.customThemeCss
    if (settings.uiSettings.theme !== CUSTOM_THEME_ID || typeof document === 'undefined') {
      return new Map<CustomColorName, string>()
    }
    const style = getComputedStyle(document.documentElement)
    return new Map(
      CUSTOM_COLORS.map(({ name }) => [
        name,
        cssColorToHex(style.getPropertyValue(name).trim()) ?? '#888888',
      ]),
    )
  })

  const CSS_FILTER = [{ name: 'CSS', extensions: ['css'] }]

  async function exportTheme() {
    try {
      const target = await resolveSaveTarget(
        `aventura-theme-${settings.uiSettings.theme}.css`,
        CSS_FILTER,
      )
      if (!target) return
      await writeTextFile(target.destPath, await settings.exportThemeCss())
      ui.showToast('Theme exported')
    } catch (err) {
      ui.showToast(`Export failed: ${errMessage(err)}`, 'error')
    }
  }

  async function importTheme() {
    try {
      const path = await open({ filters: openFilters(CSS_FILTER) })
      if (typeof path !== 'string') return
      if (await settings.importCustomTheme(await readTextFile(path))) {
        ui.showToast('Theme imported')
      }
    } catch (err) {
      ui.showToast(`Import failed: ${errMessage(err)}`, 'error')
    }
  }

  const storyWidthIndex = $derived(
    Math.max(
      0,
      STORY_WIDTH_OPTIONS.findIndex((o) => o.key === settings.uiSettings.storyMaxWidth),
    ),
  )

  let isCheckingUpdates = $state(false)
  let updateMessage = $state<string | null>(null)
  let customDictionaryWords = $state<string[]>([])
  let customDictionaryInput = $state('')
  let loadingCustomDictionary = $state(false)
  let customDictionaryBusy = $state(false)

  onMount(() => {
    void loadCustomDictionary()
  })

  async function loadCustomDictionary() {
    loadingCustomDictionary = true
    try {
      customDictionaryWords = await grammarService.getCustomWords()
    } catch (error) {
      console.error('[Interface] Failed to load custom dictionary:', error)
      ui.showToast('Failed to load custom dictionary', 'error')
    } finally {
      loadingCustomDictionary = false
    }
  }

  async function handleAddCustomWord() {
    const input = customDictionaryInput
    if (!input.trim()) return

    customDictionaryBusy = true
    try {
      const result = await grammarService.addWord(input)
      if (result === 'added') {
        customDictionaryInput = ''
        customDictionaryWords = await grammarService.getCustomWords()
        ui.showToast('Word added to custom dictionary', 'info')
        return
      }

      if (result === 'exists') {
        ui.showToast('Word is already in your custom dictionary', 'warning')
        return
      }

      ui.showToast('Only single words can be added to the dictionary', 'warning')
    } catch (error) {
      console.error('[Interface] Failed to add custom dictionary word:', error)
      ui.showToast('Failed to add word to dictionary', 'error')
    } finally {
      customDictionaryBusy = false
    }
  }

  function handleCustomDictionaryInputKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void handleAddCustomWord()
  }

  async function handleRemoveCustomWord(word: string) {
    customDictionaryBusy = true
    try {
      const result = await grammarService.removeWord(word)
      if (result === 'removed') {
        customDictionaryWords = await grammarService.getCustomWords()
        return
      }

      if (result === 'not_found') {
        customDictionaryWords = await grammarService.getCustomWords()
        ui.showToast('Word not found in custom dictionary', 'warning')
        return
      }

      ui.showToast('Invalid dictionary word', 'warning')
    } catch (error) {
      console.error('[Interface] Failed to remove custom dictionary word:', error)
      ui.showToast('Failed to remove word from dictionary', 'error')
    } finally {
      customDictionaryBusy = false
    }
  }

  async function handleClearCustomDictionary() {
    if (customDictionaryWords.length === 0) return
    const confirmed = confirm('Clear all custom dictionary words? This cannot be undone.')
    if (!confirmed) return

    customDictionaryBusy = true
    try {
      await grammarService.clearCustomWords()
      customDictionaryWords = []
      ui.showToast('Custom dictionary cleared', 'info')
    } catch (error) {
      console.error('[Interface] Failed to clear custom dictionary:', error)
      ui.showToast('Failed to clear custom dictionary', 'error')
    } finally {
      customDictionaryBusy = false
    }
  }

  async function handleCheckForUpdates() {
    isCheckingUpdates = true
    updateMessage = null
    try {
      const info = await updaterService.checkForUpdates()
      await settings.setLastChecked(Date.now())
      if (info.available) {
        // Hand off to the dialog, which is the only place that can actually act on it.
        updateNotifier.show(info)
        updateMessage = null
      } else {
        updateMessage = "You're up to date!"
      }
    } catch (error) {
      // Report the reason rather than a flat "failed": "no published release" and
      // "cannot reach the server" call for completely different responses from the user.
      updateMessage = error instanceof UpdateError ? error.message : 'Failed to check for updates.'
      console.error('[Interface] Update check failed:', error)
    } finally {
      isCheckingUpdates = false
    }
  }

  import type { FontSizeOption } from '#lib/types/index.ts'

  const fontSizes = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
    { value: 'xlarge', label: 'X-Large' },
    { value: 'xxlarge', label: 'XX-Large' },
  ] as const

  const ACTIVITY_REPORTING_OPTIONS = [
    { key: 'off', label: 'Off', hint: 'Show the usual waiting animation' },
    { key: 'line', label: 'Status line', hint: 'Name the step running now, expandable' },
    { key: 'tree', label: 'Full timeline', hint: 'Open the whole turn timeline by default' },
  ] as const

  const activitySegment =
    'flex flex-col items-center justify-center gap-1 rounded-md border px-1.5 py-2 transition-colors'
  const activitySegmentOn = 'border-primary/60 bg-primary/10 text-foreground font-semibold'
  const activitySegmentOff =
    'border-border/40 bg-background/60 text-muted-foreground hover:bg-accent/40'
</script>

<div class="space-y-4">
  <!-- Theme Selection -->
  <div>
    <Label class="mb-2 block">Theme</Label>
    <Select.Root
      type="single"
      value={settings.uiSettings.theme}
      onValueChange={(v) => settings.setTheme(v)}
    >
      <Select.Trigger class="h-10 w-full">
        {THEMES.find((t) => t.id === settings.uiSettings.theme)?.label ?? 'Select theme'}
      </Select.Trigger>
      <Select.Content>
        {#each THEMES as theme (theme.id)}
          <Select.Item value={theme.id} label={theme.label}>
            {theme.label}
          </Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
    <p class="text-muted-foreground mt-1 text-xs">
      {THEMES.find((t) => t.id === settings.uiSettings.theme)?.description ?? ''}
    </p>
    <div class="mt-2 flex gap-2">
      <Button variant="outline" size="sm" onclick={exportTheme}>Export CSS</Button>
      <Button variant="outline" size="sm" onclick={importTheme}>Import CSS</Button>
    </div>
    {#if settings.uiSettings.theme === CUSTOM_THEME_ID}
      <div class="mt-3 flex flex-col gap-2 ps-1">
        {#each CUSTOM_COLORS as color (color.name)}
          <div class="flex items-center justify-between gap-3">
            <Label class="text-sm">{color.label}</Label>
            <ColorPicker
              label={color.label}
              value={customColors.get(color.name) ?? '#888888'}
              onChange={(c) => settings.setCustomColor(color.name, c)}
            />
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Font Size -->
  <div>
    <Label class="mb-2 block">Font Size</Label>
    <Select.Root
      type="single"
      value={settings.uiSettings.fontSize}
      onValueChange={(v) => settings.setFontSize(v as FontSizeOption)}
    >
      <Select.Trigger class="h-10 w-full">
        {fontSizes.find((s) => s.value === settings.uiSettings.fontSize)?.label ?? 'Select size'}
      </Select.Trigger>
      <Select.Content>
        {#each fontSizes as size (size.value)}
          <Select.Item value={size.value} label={size.label}>
            {size.label}
          </Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </div>

  <!-- Story Content Width -->
  <div class="space-y-2">
    <div class="flex items-center justify-between">
      <Label>Story Content Width</Label>
      <span class="text-muted-foreground text-sm">
        {STORY_WIDTH_OPTIONS[storyWidthIndex]?.label ?? 'Default'}
      </span>
    </div>
    <p class="text-muted-foreground text-xs">
      Max width of the story area — applies to text and inline images
    </p>
    <Slider
      type="single"
      min={0}
      max={STORY_WIDTH_OPTIONS.length - 1}
      step={1}
      value={storyWidthIndex}
      onValueChange={(idx) => settings.setStoryMaxWidth(STORY_WIDTH_OPTIONS[idx].key)}
    />
    <div class="text-muted-foreground flex justify-between text-xs">
      <span>{STORY_WIDTH_OPTIONS[0].label}</span>
      <span>{STORY_WIDTH_OPTIONS[STORY_WIDTH_OPTIONS.length - 1].label}</span>
    </div>
  </div>

  <!-- Word Count Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Word Count</Label>
      <p class="text-muted-foreground text-xs">
        Display current story word count in the status bar
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.showWordCount}
      onCheckedChange={(v) => {
        settings.uiSettings.showWordCount = v
        database.setSetting('show_word_count', v.toString())
      }}
    />
  </div>

  <!-- Entry Number and Time -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Show Entry Number and Time</Label>
      <p class="text-muted-foreground text-xs">
        Show each entry's number and in-story time in the story
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.showEntryNumberAndTime}
      onCheckedChange={(v) => settings.setShowEntryNumberAndTime(v)}
    />
  </div>

  <!-- Chapter Banners -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Show Chapter Banners</Label>
      <p class="text-muted-foreground text-xs">
        Mark where each chapter begins in the story, with its title and summary
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.showChapterBanners}
      onCheckedChange={(v) => settings.setShowChapterBanners(v)}
    />
  </div>

  <!-- Dialogue Highlighting -->
  <div class="space-y-3">
    <div class="flex items-center justify-between">
      <div>
        <Label>Highlight Dialogue</Label>
        <p class="text-muted-foreground text-xs">
          Colour quoted speech in the story text. No effect on stories using Visual Prose Styling.
        </p>
      </div>
      <Switch
        checked={settings.uiSettings.highlightDialogue}
        onCheckedChange={(v) => settings.setHighlightDialogue(v)}
      />
    </div>

    {#if settings.uiSettings.highlightDialogue}
      <div class="flex items-center justify-between gap-3 pl-1">
        <div>
          <Label class="text-sm">Dialogue Colour</Label>
          <p class="text-muted-foreground text-xs">
            {settings.uiSettings.dialogueColor
              ? 'Custom colour'
              : "Following the current theme's accent"}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          {#if settings.uiSettings.dialogueColor}
            <Button variant="ghost" size="sm" onclick={() => settings.setDialogueColor('')}>
              Use theme accent
            </Button>
          {/if}
          <ColorPicker
            label="Dialogue colour"
            value={effectiveDialogueColor}
            onChange={(c) => settings.setDialogueColor(c)}
          />
        </div>
      </div>

      <p class="prose-content border-border text-muted-foreground rounded-md border p-3 text-sm">
        The captain leaned closer.
        <span class="dialogue-line" style:color={effectiveDialogueColor}>
          "We sail before dawn."
        </span>
      </p>
    {/if}
  </div>

  <!-- Spellcheck Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Spellcheck</Label>
      <p class="text-muted-foreground text-xs">Grammar and spelling suggestions while typing</p>
    </div>
    <Switch
      checked={settings.uiSettings.spellcheckEnabled}
      onCheckedChange={(v) => settings.setSpellcheckEnabled(v)}
    />
  </div>

  <!-- Custom Dictionary -->
  <div class="space-y-3 rounded-lg border p-3">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <Label>Custom Dictionary</Label>
        <p class="text-muted-foreground text-xs">
          Permanently ignore these spellings ({customDictionaryWords.length} words)
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onclick={handleClearCustomDictionary}
        disabled={customDictionaryBusy || customDictionaryWords.length === 0}
      >
        <Trash2 class="mr-1.5 h-3.5 w-3.5" />
        Clear all
      </Button>
    </div>

    <div class="flex gap-2">
      <Input
        placeholder="Add custom word..."
        bind:value={customDictionaryInput}
        onkeydown={handleCustomDictionaryInputKeydown}
      />
      <Button
        variant="outline"
        size="icon"
        onclick={handleAddCustomWord}
        disabled={customDictionaryBusy || !customDictionaryInput.trim()}
        title="Add custom word"
      >
        <Plus class="h-4 w-4" />
      </Button>
    </div>

    {#if loadingCustomDictionary}
      <p class="text-muted-foreground text-xs">Loading dictionary...</p>
    {:else if customDictionaryWords.length === 0}
      <p class="text-muted-foreground text-xs">No custom words saved yet.</p>
    {:else}
      <ScrollArea class="h-24 w-full rounded-md border">
        <div class="flex flex-wrap gap-1 p-2">
          {#each customDictionaryWords as word, i (i)}
            <Badge variant="secondary" class="gap-1 pr-1">
              <span class="max-w-36 truncate">{word}</span>
              <button
                class="hover:text-destructive text-muted-foreground p-0 transition-colors"
                onclick={() => handleRemoveCustomWord(word)}
                title="Remove word"
                disabled={customDictionaryBusy}
              >
                <X class="h-3 w-3" />
              </button>
            </Badge>
          {/each}
        </div>
      </ScrollArea>
    {/if}
  </div>

  <!-- Suggestions Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Suggestions</Label>
      <p class="text-muted-foreground text-xs">
        Show AI-generated action choices and plot suggestions
      </p>
    </div>
    <Switch
      checked={!settings.uiSettings.disableSuggestions}
      onCheckedChange={(v) => settings.setDisableSuggestions(!v)}
    />
  </div>

  <!-- Action Prefixes Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Action Prefixes</Label>
      <p class="text-muted-foreground text-xs">Show Do/Say/Think buttons for input</p>
    </div>
    <Switch
      checked={!settings.uiSettings.disableActionPrefixes}
      onCheckedChange={(v) => settings.setDisableActionPrefixes(!v)}
    />
  </div>

  <!-- Show Reasoning Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Reasoning Block</Label>
      <p class="text-muted-foreground text-xs">Show thought process display</p>
    </div>
    <Switch
      checked={settings.uiSettings.showReasoning}
      onCheckedChange={(v) => settings.setShowReasoning(v)}
    />
  </div>

  <!-- Generation Activity -->
  <div class="space-y-2">
    <div>
      <Label>Generation Activity</Label>
      <p class="text-muted-foreground text-xs">
        Report what a turn is doing while it generates, and how long each step took. Separate from
        Debug Mode.
      </p>
    </div>
    <div class="grid grid-cols-3 gap-1.5">
      {#each ACTIVITY_REPORTING_OPTIONS as option (option.key)}
        <button
          type="button"
          class={cn(
            activitySegment,
            settings.uiSettings.activityReporting === option.key
              ? activitySegmentOn
              : activitySegmentOff,
          )}
          aria-pressed={settings.uiSettings.activityReporting === option.key}
          title={option.hint}
          onclick={() => settings.setActivityReporting(option.key)}
        >
          <span class="text-xs">{option.label}</span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Auto Scroll Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Auto Scroll</Label>
      <p class="text-muted-foreground text-xs">
        Automatically scroll to the latest message during generation
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.autoScroll}
      onCheckedChange={(v) => settings.setAutoScroll(v)}
    />
  </div>

  <!-- Scroll to Top Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Floating Scroll to Top Button</Label>
      <p class="text-muted-foreground text-xs">
        Show a floating button to jump to the first story entry
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.showScrollToTop}
      onCheckedChange={(v) => settings.setShowScrollToTop(v)}
    />
  </div>

  <!-- Scroll to Bottom Toggle -->
  <div class="flex items-center justify-between">
    <div>
      <Label>Floating Scroll to Bottom Button</Label>
      <p class="text-muted-foreground text-xs">
        Show a floating button to jump to the latest story entry
      </p>
    </div>
    <Switch
      checked={settings.uiSettings.showScrollToBottom}
      onCheckedChange={(v) => settings.setShowScrollToBottom(v)}
    />
  </div>

  {#if showIncognitoKeyboard}
    <!-- Incognito Keyboard Toggle -->
    <div class="flex items-center justify-between">
      <div>
        <Label>Incognito Keyboard</Label>
        <p class="text-muted-foreground text-xs">
          Ask the keyboard not to learn from what you type. Not all keyboards honour this.
        </p>
      </div>
      <Switch
        checked={settings.uiSettings.incognitoKeyboard}
        onCheckedChange={(v) => settings.setIncognitoKeyboard(v)}
      />
    </div>
  {/if}

  <!-- Translation Section -->
  <div class="space-y-3">
    <div class="flex items-center gap-2">
      <Languages class="text-muted-foreground h-4 w-4" />
      <Label class="text-base font-medium">Translation</Label>
    </div>

    <div class="flex items-center justify-between">
      <div>
        <Label>Enable Translation</Label>
        <p class="text-muted-foreground text-xs">
          Translate AI responses to your language while keeping English prompts for optimal LLM
          performance
        </p>
      </div>
      <Switch
        checked={settings.translationSettings.enabled}
        onCheckedChange={(v) => {
          settings.translationSettings.enabled = v
          settings.saveTranslationSettings()
        }}
      />
    </div>

    {#if settings.translationSettings.enabled}
      <!-- Target Language -->
      <div>
        <Label class="mb-2 block">Target Language</Label>
        <Select.Root
          type="single"
          value={settings.translationSettings.targetLanguage}
          onValueChange={(v) => {
            settings.translationSettings.targetLanguage = v
            settings.saveTranslationSettings()
          }}
        >
          <Select.Trigger class="h-10 w-full">
            {getSupportedLanguages().find(
              (l) => l.code === settings.translationSettings.targetLanguage,
            )?.name ?? 'Select language'}
          </Select.Trigger>
          <Select.Content class="max-h-60">
            {#each getSupportedLanguages() as lang (lang.code)}
              <Select.Item value={lang.code} label={lang.name}>
                {lang.name}
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
        <p class="text-muted-foreground mt-1 text-xs">Language for translated content display</p>
      </div>

      <!-- Translate Narration -->
      <div class="flex items-center justify-between">
        <div>
          <Label>Translate Narration</Label>
          <p class="text-muted-foreground text-xs">
            Translate AI-generated story content after generation
          </p>
        </div>
        <Switch
          checked={settings.translationSettings.translateNarration}
          onCheckedChange={(v) => {
            settings.translationSettings.translateNarration = v
            settings.saveTranslationSettings()
          }}
        />
      </div>

      <!-- Translate User Input -->
      <div class="flex items-center justify-between">
        <div>
          <Label>Translate User Input</Label>
          <p class="text-muted-foreground text-xs">
            Translate your input to English before sending to the AI
          </p>
        </div>
        <Switch
          checked={settings.translationSettings.translateUserInput}
          onCheckedChange={(v) => {
            settings.translationSettings.translateUserInput = v
            settings.saveTranslationSettings()
          }}
        />
      </div>

      <!-- Translate World State -->
      <div class="flex items-center justify-between">
        <div>
          <Label>Translate World State</Label>
          <p class="text-muted-foreground text-xs">
            Translate character names, locations, and items in the UI
          </p>
        </div>
        <Switch
          checked={settings.translationSettings.translateWorldState}
          onCheckedChange={(v) => {
            settings.translationSettings.translateWorldState = v
            settings.saveTranslationSettings()
          }}
        />
      </div>
    {/if}
  </div>

  <Separator class="my-4" />

  <!-- Updates Section -->
  <div class="space-y-4">
    <Label class="text-base font-medium">Updates</Label>

    <!-- Check for Updates Button -->
    <div class="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onclick={handleCheckForUpdates}
        disabled={isCheckingUpdates}
      >
        {#if isCheckingUpdates}
          <Loader2 class="mr-2 h-4 w-4 animate-spin" />
          Checking...
        {:else}
          <RefreshCw class="mr-2 h-4 w-4" />
          Check for Updates
        {/if}
      </Button>
      {#if updateMessage}
        <span class="text-muted-foreground text-sm">{updateMessage}</span>
      {/if}
    </div>

    <!-- Check on Startup Toggle -->
    <div class="flex items-center justify-between">
      <div>
        <Label>Check on Startup</Label>
        <p class="text-muted-foreground text-xs">
          Look for a new version when the app starts, and offer it if one is found
        </p>
      </div>
      <Switch
        checked={settings.updateSettings.autoCheck}
        onCheckedChange={(v) => settings.setAutoCheck(v)}
      />
    </div>
  </div>
</div>
