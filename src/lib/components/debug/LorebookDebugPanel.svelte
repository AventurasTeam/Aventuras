<script lang="ts">
  import { ui } from '#lib/stores/ui.svelte.ts'
  import { story } from '#lib/stores/story.svelte.ts'
  import type { Severity } from '#lib/services/ai/index.ts'
  import {
    contextActions,
    inclusionChange,
    liveLorebookEntry,
    responseContext,
    shownNarrationId,
    unlocksWithTurn,
    unmatchedEntry,
    type ContextSource,
  } from '#lib/services/responseContext/index.ts'
  import { entryNumber, nextEntryNumber } from '#lib/utils/storyNavigation.ts'
  import {
    positionsToTurns,
    splitTier1,
    splitTier2,
    splitTier3,
    type RetrievalSnapshotEntry,
  } from '#lib/services/ai/retrieval/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import {
    BookOpen,
    Globe,
    Users,
    MapPin,
    Package,
    Shield,
    Lightbulb,
    Calendar,
    SquarePen,
    PanelRight,
    PinOff,
    CircleQuestionMark,
    X,
    ChevronDown,
    Loader2,
    Merge,
    Brain,
    Feather,
  } from '@lucide/svelte'
  import { runManualLoreManagement } from '#lib/services/generation/index.ts'
  import DuplicatesModal from '#lib/components/duplicates/DuplicatesModal.svelte'

  import * as ResponsiveModal from '#lib/components/ui/responsive-modal/index.ts'
  import * as Collapsible from '#lib/components/ui/collapsible/index.ts'
  import { ScrollArea } from '#lib/components/ui/scroll-area/index.ts'
  import { Badge } from '#lib/components/ui/badge/index.ts'
  import { Card, CardContent } from '#lib/components/ui/card/index.ts'
  import { Separator } from '#lib/components/ui/separator/index.ts'
  import { cn } from '#lib/utils/cn.ts'
  import { errMessage } from '#lib/utils/error.ts'
  import type { Entry, EntryInjectionMode, SidebarTab } from '#lib/types/index.ts'

  let duplicatesOpen = $state(false)

  const source = $derived<ContextSource>({
    entries: story.entries,
    records: ui.contextRecords,
    inProgressId: ui.streamingNarrationEntryId,
  })
  const narrationId = $derived(shownNarrationId(ui.responseContextEntryId, source))
  const context = $derived(responseContext(narrationId, source, ui.styleReviews))
  const snapshot = $derived(context.status === 'recorded' ? context.snapshot : null)
  const texts = $derived(context.status === 'recorded' ? context.texts : null)

  const actions = $derived(contextActions(narrationId, source, story.entriesLocked))
  const actionsDisabled = $derived(actions === 'disabled')
  const unlocksHere = $derived(unlocksWithTurn(narrationId, source, ui.isGenerating))

  const savedNarration = $derived(story.entries.find((e) => e.id === narrationId))
  const isInherited = $derived(
    !!savedNarration &&
      (savedNarration.branchId ?? null) !== (story.currentStory?.currentBranchId ?? null),
  )

  const title = $derived.by(() => {
    if (narrationId === null) return 'Narrative Context'
    // A turn in progress has no position yet; it is saved after the last entry.
    const number = savedNarration ? entryNumber(savedNarration) : nextEntryNumber(story.entries)
    return `Narrative Context · Entry ${number}`
  })

  const sections = $derived(
    snapshot
      ? [
          {
            title: 'Lorebook',
            icon: BookOpen,
            entries: snapshot.lorebook,
            tokens: snapshot.tokens?.lorebook ?? 0,
          },
          {
            title: 'World State',
            icon: Globe,
            entries: snapshot.worldState,
            tokens: snapshot.tokens?.worldState ?? 0,
          },
        ].filter((s) => s.entries.length > 0)
      : [],
  )

  // What the reviewer provided, not what the narrator made of it: that depends on the pack.
  const styleReview = $derived(context.review)

  const total = $derived(sections.reduce((sum, s) => sum + s.entries.length, 0))
  const totalTokens = $derived(sections.reduce((sum, s) => sum + s.tokens, 0))

  /**
   * Tier 1 is three different things wearing one label, so it is shown as three.
   *
   * The distinction is the whole reason to open this panel: an always-inject entry is in
   * every prompt until someone changes it, a carry-over leaves on its own in a few turns,
   * and live state comes and goes with the scene. Only the first is a standing cost.
   */
  const protagonistName = $derived(story.protagonist?.name ?? 'the protagonist')

  const groupLabels = $derived<Record<string, { label: string; description: string }>>({
    always: {
      label: 'Always Inject',
      description: 'Pinned by the author — in every prompt until the mode is changed',
    },
    carried: {
      label: 'Carried Over',
      description: `Was live state until recently — a character who left the scene, an item ${protagonistName} dropped. Fades out on its own when the countdown runs out`,
    },
    state: {
      label: 'Live State',
      description: `Where ${protagonistName} is, who is in the scene now, what they are carrying, what's still open`,
    },
    matched: { label: 'Keyword Matched', description: 'Named directly by the scene' },
    viaScene: {
      label: 'Matched Through the Scene',
      description: 'Named by something the scene already pulled in, not by the scene itself',
    },
    wholesale: {
      label: 'Included Whole',
      description: 'The leftover fit within budget, so all of it went in — no LLM call needed',
    },
    selected: {
      label: 'LLM Selected',
      description: 'The leftover was over budget, so the LLM picked from it',
    },
  })

  /** Tiers 1 and 3 each cover more than one behaviour, so both are shown split. */
  function groupsOf(entries: RetrievalSnapshotEntry[]) {
    const { always, carried, pinnedByState } = splitTier1(entries)
    const { direct, viaScene } = splitTier2(entries)
    const { wholesale, selected } = splitTier3(entries)
    return [
      { key: 'always', tier: 1, entries: always },
      { key: 'carried', tier: 1, entries: carried },
      { key: 'state', tier: 1, entries: pinnedByState },
      { key: 'matched', tier: 2, entries: direct },
      { key: 'viaScene', tier: 2, entries: viaScene },
      { key: 'wholesale', tier: 3, entries: wholesale },
      { key: 'selected', tier: 3, entries: selected },
    ].filter((g) => g.entries.length > 0)
  }

  /** Leave the panel for the entry itself, which is where keywords and text are edited. */
  function openEntry(entryId: string) {
    ui.responseContextOpen = false
    ui.setActivePanel('lorebook')
    ui.selectLorebookEntry(entryId)
  }

  /**
   * World state has no per-entity view, only the four sidebar tabs, so this opens the tab
   * the entity lives in rather than the entity itself.
   */
  const SIDEBAR_TAB_FOR_TYPE: Record<string, SidebarTab> = {
    character: 'characters',
    location: 'locations',
    item: 'inventory',
    storyBeat: 'quests',
  }

  function openInSidebar(type: string) {
    const tab = SIDEBAR_TAB_FOR_TYPE[type]
    if (!tab) return
    ui.responseContextOpen = false
    ui.setSidebarTab(tab)
    if (!ui.sidebarOpen) ui.closeNavPanelOnMobile()
    ui.sidebarOpen = true
  }

  /**
   * A carry-over as "turns left of the window it started with".
   *
   * Both numbers are story positions on the way in — two per turn — so both are converted.
   * Reads `n/n` on the turn it was activated and `0/n` on its last one: zero margin left,
   * still in this prompt, gone from the next.
   */
  function carryOver(entry: RetrievalSnapshotEntry) {
    const left = positionsToTurns(entry.stickyPositionsLeft ?? 0)
    const total = positionsToTurns(entry.stickyPositionsTotal ?? entry.stickyPositionsLeft ?? 0)
    return { left, total, ratio: total > 0 ? left / total : 0 }
  }

  /** Fills as the window runs out, so it reads at a glance rather than by arithmetic. */
  function carryOverStyle(ratio: number): { text: string; bar: string } {
    if (ratio <= 0.34) return { text: 'text-rose-500', bar: 'bg-rose-500' }
    if (ratio <= 0.67) return { text: 'text-amber-500', bar: 'bg-amber-500' }
    return { text: 'text-emerald-500', bar: 'bg-emerald-500' }
  }

  /** End a carry-over now rather than waiting for its countdown. */
  function clearCarryOver(entryId: string, name: string) {
    ui.clearActivationFor(entryId)
    showCarryOverEnded(name)
  }

  function showCarryOverEnded(name: string) {
    ui.showToast(
      `"${name}" is no longer carried over. From the next turn, it is included like any other entry.`,
    )
  }

  /** Rounded for the header: the point is the order of magnitude, not the last digit. */
  function formatTokens(count: number): string {
    return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count)
  }

  /** Demote an always-inject entry to keyword matching, from where its cost is visible. */
  async function makeKeywordMatched(entry: Entry) {
    try {
      await story.updateLorebookEntry(entry.id, {
        injection: { ...entry.injection, mode: 'keyword' },
      })
    } catch (error) {
      ui.showToast(errMessage(error), 'error')
      return
    }
    showInclusionChange(entry.name, 'keyword')
  }

  function showInclusionChange(name: string, mode: EntryInjectionMode) {
    const message = inclusionChange(name, mode)
    if (message) ui.showToast(message)
  }

  const tierColors: Record<number, string> = {
    1: 'text-green-600 dark:text-green-400 border-green-500/20 bg-green-500/5',
    2: 'text-amber-600 dark:text-amber-400 border-amber-500/20 bg-amber-500/5',
    3: 'text-purple-600 dark:text-purple-400 border-purple-500/20 bg-purple-500/5',
  }

  const tierIndicatorColors: Record<number, string> = {
    1: 'bg-green-500',
    2: 'bg-amber-500',
    3: 'bg-purple-500',
  }

  const chipClass = 'h-5 px-1.5 font-mono text-[10px]'

  /** Low stays quiet so the patterns worth fixing stand out. */
  const severityChips: Record<Severity, string> = {
    low: 'text-muted-foreground',
    medium: 'border-amber-500/40 text-amber-700 dark:text-amber-400',
    high: 'border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400',
  }

  const typeIcons: Record<string, typeof Users> = {
    character: Users,
    location: MapPin,
    item: Package,
    storyBeat: Calendar,
    faction: Shield,
    concept: Lightbulb,
    event: Calendar,
  }

  function getIcon(type: string) {
    return typeIcons[type] || BookOpen
  }

  function tierCount(entries: RetrievalSnapshotEntry[], tier: number): number {
    return entries.filter((e) => e.tier === tier).length
  }
</script>

{#snippet tierBadges(entries: RetrievalSnapshotEntry[])}
  <div class="flex flex-wrap gap-2">
    <Badge
      variant="outline"
      class="border-green-500/40 bg-green-500/5 text-green-700 dark:text-green-400"
    >
      Tier 1: {tierCount(entries, 1)}
    </Badge>
    <Badge
      variant="outline"
      class="border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-400"
    >
      Tier 2: {tierCount(entries, 2)}
    </Badge>
    <Badge
      variant="outline"
      class="border-purple-500/40 bg-purple-500/5 text-purple-700 dark:text-purple-400"
    >
      Tier 3: {tierCount(entries, 3)}
    </Badge>
  </div>
{/snippet}

{#snippet styleReviewSection()}
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <h3 class="flex items-center gap-2 text-base font-semibold">
        <Feather class="h-4 w-4" />
        Style Review
      </h3>
      {#if styleReview.status === 'applied'}
        <Badge variant="outline" class="text-muted-foreground font-normal">
          {styleReview.guidance.reviewedEntryCount}
          {styleReview.guidance.reviewedEntryCount === 1 ? 'entry' : 'entries'} reviewed
        </Badge>
      {/if}
    </div>
    {#if styleReview.status === 'applied'}
      {@const guidance = styleReview.guidance}
      {#if guidance.overallAssessment}
        <div class="space-y-1.5">
          {@render groupHeader(
            'bg-sky-500',
            'Overall assessment',
            "The reviewer's summary of the prose",
          )}
          <p
            class="text-foreground/90 rounded-md border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-sm leading-relaxed"
          >
            {guidance.overallAssessment}
          </p>
        </div>
      {/if}
      {#if styleReview.patterns.length > 0}
        <div class="space-y-1.5">
          {@render groupHeader(
            'bg-amber-500',
            'Overused patterns',
            'Phrases the reviewer found repeated too often',
            styleReview.patterns.length,
          )}
          <div class="grid grid-cols-1 gap-1">
            {#each styleReview.patterns as pattern, i (i)}
              <div
                class="space-y-1 rounded-md border border-amber-500/20 bg-amber-500/5 px-2 py-1.5 text-sm"
              >
                <div class="flex items-center gap-2">
                  <span class="min-w-0 font-medium text-amber-700 dark:text-amber-400">
                    {pattern.phrase}
                  </span>
                  <span class="ml-auto flex shrink-0 items-center gap-1">
                    <Badge
                      variant="outline"
                      class={cn(chipClass, 'text-muted-foreground')}
                      title="Times it was used"
                    >
                      {pattern.frequency}×
                    </Badge>
                    <Badge variant="outline" class={cn(chipClass, severityChips[pattern.severity])}>
                      {pattern.severity}
                    </Badge>
                  </span>
                </div>
                {@render patternText("What's wrong", pattern.issue)}
                {@render patternText('What to change', pattern.fix)}
                {#if pattern.alternatives.length > 0}
                  {@render patternPart('Suggested alternatives')}
                  <ul class="text-muted-foreground list-disc space-y-0.5 pl-5 text-xs">
                    {#each pattern.alternatives as alternative, j (j)}
                      <li>{alternative}</li>
                    {/each}
                  </ul>
                {/if}
              </div>
            {/each}
          </div>
        </div>
      {/if}
    {:else}
      <p class="text-muted-foreground text-xs">
        {#if styleReview.status === 'none'}
          No style review was in effect for this response. The narrator got no review-derived style
          guidance.
        {:else if styleReview.status === 'off'}
          The Style Reviewer was off for this response.
        {:else if styleReview.status === 'unused'}
          The story's prompts do not use the style review. The narrator got no review-derived style
          guidance.
        {:else if styleReview.status === 'missing'}
          The style review used for this response is no longer available.
        {:else}
          The style review status was not recorded for this response.
        {/if}
      </p>
    {/if}
    {#if 'newerFailure' in styleReview && styleReview.newerFailure}
      <p class="text-xs text-amber-600 dark:text-amber-400">
        The newest review failed: {styleReview.newerFailure}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet patternText(label: string, text: string)}
  {#if text}
    {@render patternPart(label)}
    <p class="text-foreground/90 text-xs leading-relaxed">{text}</p>
  {/if}
{/snippet}

{#snippet patternPart(label: string)}
  <p class="text-muted-foreground pt-0.5 text-[10px] tracking-wide uppercase opacity-70">
    {label}
  </p>
{/snippet}

{#snippet groupHeader(dotClass: string, label: string, description: string, count?: number)}
  <div class="flex items-baseline gap-2">
    <div class={cn('h-2 w-2 shrink-0 translate-y-[-1px] rounded-full', dotClass)}></div>
    <div class="min-w-0 sm:flex sm:items-baseline sm:gap-2">
      <h4 class="text-sm font-semibold sm:shrink-0">
        {label}
        {#if count !== undefined}
          <span class="text-muted-foreground ml-1 font-normal">({count})</span>
        {/if}
      </h4>
      <p class="text-muted-foreground/60 text-[11px] sm:truncate">{description}</p>
    </div>
  </div>
{/snippet}

{#snippet tierGroup(
  key: string,
  tier: number,
  entries: RetrievalSnapshotEntry[],
  isLorebook: boolean,
)}
  <div class="space-y-1.5">
    {@render groupHeader(
      tierIndicatorColors[tier],
      groupLabels[key].label,
      groupLabels[key].description,
      entries.length,
    )}

    <div class="grid grid-cols-1 gap-1">
      {#each entries as entry, index (`${entry.type}-${entry.name}-${index}`)}
        {@const Icon = getIcon(entry.type)}
        <!-- None once the entry is deleted, or in a story imported before its recorded ids were translated. -->
        {const liveEntry = $derived(
          isLorebook && actions !== 'hidden'
            ? liveLorebookEntry(entry.id, story.lorebookEntries)
            : undefined,
        )}
        <div
          class={cn(
            'flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm',
            tierColors[tier],
          )}
        >
          <Icon class="h-3.5 w-3.5 shrink-0 opacity-70" />
          <span class="truncate font-medium">{entry.name}</span>

          <span
            class="text-muted-foreground shrink-0 text-[10px] tracking-wide uppercase opacity-70"
          >
            {entry.type}
          </span>

          {#if entry.reason && entry.stickyPositionsLeft === undefined}
            <!-- Only the leftover width, so the name is cut last. -->
            <span
              class="text-muted-foreground min-w-0 flex-1 truncate text-xs"
              title={entry.reason}
            >
              {entry.reason.replace(/^matched:\s*/i, '')}
            </span>
          {/if}

          <span class="ml-auto flex shrink-0 items-center gap-1">
            {#if entry.stickyPositionsLeft !== undefined}
              {@const carry = carryOver(entry)}
              {@const style = carryOverStyle(carry.ratio)}
              <span
                class="flex shrink-0 items-center gap-1.5"
                title={`${carry.left} of ${carry.total} turns of carry-over left`}
              >
                <span class="bg-muted h-1 w-8 overflow-hidden rounded-full">
                  <span
                    class={cn('block h-full rounded-full transition-all', style.bar)}
                    style={`width: ${Math.max(8, carry.ratio * 100)}%`}
                  ></span>
                </span>
                <span class={cn('font-mono text-xs whitespace-nowrap', style.text)}>
                  {carry.left}/{carry.total}
                </span>
              </span>
              {#if liveEntry && ui.hasActivation(entry.id)}
                <Button
                  variant="ghost"
                  size="icon"
                  class="h-6 w-6"
                  title="Drop the carry-over now"
                  disabled={actionsDisabled}
                  onclick={() => clearCarryOver(entry.id, entry.name)}
                >
                  <X class="h-3.5 w-3.5" />
                </Button>
              {:else if liveEntry}
                {@render whatChanged('No longer carried over. Show what changed', () =>
                  showCarryOverEnded(entry.name),
                )}
              {/if}
            {/if}
            {#if liveEntry && entry.alwaysInject}
              {#if liveEntry.injection.mode === 'always'}
                <Button
                  variant="ghost"
                  size="icon"
                  class="h-6 w-6"
                  title="Switch to keyword matching"
                  disabled={actionsDisabled}
                  onclick={() => makeKeywordMatched(liveEntry)}
                >
                  <PinOff class="h-3.5 w-3.5" />
                </Button>
              {:else}
                {@render whatChanged('No longer always active. Show what changed', () =>
                  showInclusionChange(liveEntry.name, liveEntry.injection.mode),
                )}
              {/if}
            {/if}
            {#if liveEntry}
              <Button
                variant="ghost"
                size="icon"
                class="h-6 w-6"
                title="Open this entry in the Lorebook"
                disabled={actionsDisabled}
                onclick={() => openEntry(liveEntry.id)}
              >
                <SquarePen class="h-3.5 w-3.5" />
              </Button>
            {:else if isLorebook && actions !== 'hidden'}
              {@render whatChanged('Entry unavailable. Show why', () =>
                ui.showToast(unmatchedEntry(entry.name, isInherited)),
              )}
            {:else if !isLorebook && actions !== 'hidden' && SIDEBAR_TAB_FOR_TYPE[entry.type]}
              <Button
                variant="ghost"
                size="icon"
                class="h-6 w-6"
                title="Show this in the sidebar"
                disabled={actionsDisabled}
                onclick={() => openInSidebar(entry.type)}
              >
                <PanelRight class="h-3.5 w-3.5" />
              </Button>
            {/if}
          </span>
        </div>
      {/each}
    </div>
  </div>
{/snippet}

<!-- Takes the place of a control that no longer applies. Usable during a turn: it only explains. -->
{#snippet whatChanged(title: string, onclick: () => void)}
  <Button variant="ghost" size="icon" class="h-6 w-6" {title} {onclick}>
    <CircleQuestionMark class="h-3.5 w-3.5" />
  </Button>
{/snippet}

{#snippet unlockNote()}
  {#if actionsDisabled}
    <p class="text-muted-foreground text-xs leading-relaxed">
      {#if unlocksHere}
        Buttons unlock when the current turn finishes.
      {:else}
        Buttons are locked while the story is being changed. Afterwards they are on the latest
        response.
      {/if}
    </p>
  {/if}
{/snippet}

<!--
  This window is where lore management's cost is visible, so it is where a pass is asked for.
  Same icon as its section in Settings -> Advanced: it is the same agent.
-->
{#snippet loreManagementSection()}
  <div class="space-y-3">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p class="text-muted-foreground/80 text-xs leading-snug">
        {#if ui.loreManagementActive}
          {ui.loreManagementProgress || 'Working...'}
        {:else}
          Consolidates duplicates, updates entries from the story so far, and adds what is missing.
        {/if}
      </p>
      <div class="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={actionsDisabled || !story.currentStory}
          onclick={() => (duplicatesOpen = true)}
        >
          <Merge class="h-3.5 w-3.5" />
          Duplicates
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={actionsDisabled || ui.loreManagementActive || !story.currentStory}
          onclick={() => void runManualLoreManagement()}
        >
          {#if ui.loreManagementActive}
            <Loader2 class="h-3.5 w-3.5 animate-spin" />
            Running
          {:else}
            <BookOpen class="h-3.5 w-3.5 text-purple-500" />
            Run lore management
          {/if}
        </Button>
      </div>
    </div>

    <!-- The agent's own account of what it changed; see ui.lastLoreManagementSummary. -->
    {#if !ui.loreManagementActive && ui.lastLoreManagementSummary}
      <div class="bg-muted/40 space-y-1 rounded-lg border p-3">
        <p class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
          Last run · {ui.lastLoreManagementChanges}
          {ui.lastLoreManagementChanges === 1 ? 'change' : 'changes'}
        </p>
        <p class="text-foreground/90 text-xs leading-relaxed">
          {ui.lastLoreManagementSummary}
        </p>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet injectedBlock(label: string, Icon: typeof Globe, iconClass: string, text: string)}
  <Collapsible.Root class="bg-muted/20 rounded-lg border">
    <Collapsible.Trigger
      class="group hover:bg-muted/30 flex w-full items-center justify-between rounded-lg p-3 text-left transition-colors"
    >
      <div class="text-foreground/90 flex items-center gap-2 text-sm font-medium">
        <Icon class={cn('h-4 w-4', iconClass)} />
        <span>{label}</span>
      </div>
      <ChevronDown
        class="text-muted-foreground h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-180"
      />
    </Collapsible.Trigger>
    <Collapsible.Content>
      <div class="bg-muted/30 border-t">
        <ScrollArea class="h-48 w-full">
          <div class="p-4">
            <pre
              class="text-muted-foreground font-mono text-xs break-words whitespace-pre-wrap">{text}</pre>
          </div>
        </ScrollArea>
      </div>
    </Collapsible.Content>
  </Collapsible.Root>
{/snippet}

<ResponsiveModal.Root bind:open={ui.responseContextOpen}>
  <ResponsiveModal.Content class="flex h-[80vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
    <ResponsiveModal.Header class="shrink-0 border-b px-6 py-4" {title} />

    <ScrollArea class="min-h-0 flex-1">
      <div class="space-y-6 p-6">
        {#if context.status === 'recorded'}
          <div class="space-y-1">
            <p class="text-muted-foreground/80 text-xs leading-relaxed">
              What the narrator was given for this response.
              {#if actions === 'hidden'}
                Entries may have changed since.
              {/if}
            </p>
            {@render unlockNote()}
          </div>

          {#if total > 0}
            <Card class="bg-muted/40 shadow-sm">
              <CardContent class="space-y-4 p-4">
                <div class="flex items-center justify-between text-sm">
                  <span class="text-muted-foreground font-medium">Total Entries</span>
                  <div class="flex items-center gap-2">
                    {#if totalTokens > 0}
                      <span
                        class="text-muted-foreground bg-background rounded border px-2.5 py-0.5 font-mono text-xs"
                        title="Tokens these two blocks cost in the prompt, counted when they were built"
                      >
                        ~{formatTokens(totalTokens)} tok
                      </span>
                    {/if}
                    <span
                      class="text-foreground bg-background rounded border px-2.5 py-0.5 font-mono font-bold"
                    >
                      {total}
                    </span>
                  </div>
                </div>
                {#each sections as section (section.title)}
                  {@const SectionIcon = section.icon}
                  <div class="space-y-2">
                    <div
                      class="text-muted-foreground flex items-center gap-1.5 text-xs font-medium"
                    >
                      <SectionIcon class="h-3.5 w-3.5" />
                      {section.title}
                    </div>
                    {@render tierBadges(section.entries)}
                    {#if section.tokens > 0}
                      <p class="text-muted-foreground/75 text-[11px]">
                        ~{formatTokens(section.tokens)} tokens in the prompt
                      </p>
                    {/if}
                  </div>
                {/each}
              </CardContent>
            </Card>

            {#each sections as section, sectionIndex (section.title)}
              {@const SectionIcon = section.icon}
              {#if sectionIndex > 0}
                <Separator class="my-6" />
              {/if}
              <div class="space-y-4">
                <h3 class="flex items-center gap-2 text-base font-semibold">
                  <SectionIcon class="h-4 w-4" />
                  {section.title}
                </h3>
                {#each groupsOf(section.entries) as group (group.key)}
                  {@render tierGroup(
                    group.key,
                    group.tier,
                    group.entries,
                    section.title === 'Lorebook',
                  )}
                {/each}
              </div>
            {/each}
          {:else}
            <p class="text-muted-foreground text-sm">
              No lorebook or world state entries were retrieved for this response.
            </p>
          {/if}

          <!-- A review can reach the narrator in a turn that retrieved nothing. -->
          <Separator class="my-6" />
          {@render styleReviewSection()}
        {:else if context.status === 'pending'}
          <div class="space-y-1">
            <p role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 class="h-4 w-4 shrink-0 animate-spin" />
              Retrieving context for this response...
            </p>
            {@render unlockNote()}
          </div>
        {:else}
          <div class="text-muted-foreground flex flex-col items-center justify-center py-20">
            <div class="bg-muted/30 mb-6 flex h-20 w-20 items-center justify-center rounded-full">
              <BookOpen class="h-10 w-10 opacity-20" />
            </div>
            <p class="text-base font-medium">Nothing recorded yet</p>
            <p class="mt-2 max-w-xs text-center text-sm opacity-70">
              Generate a response to see what the narrator was given.
            </p>
          </div>
          {@render unlockNote()}
        {/if}

        {#if actions !== 'hidden'}
          <Separator class="my-6" />
          {@render loreManagementSection()}
        {/if}

        {#if context.status === 'recorded' && (!texts || texts.worldState || texts.lorebook || texts.memory)}
          <Separator class="my-6" />
          <div class="space-y-4">
            <h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
              Injected Prompt Blocks
            </h3>
            {#if !texts}
              <p class="text-muted-foreground text-xs">
                The exact text was not kept for this response.
              </p>
            {:else}
              {#if texts.worldState}
                {@render injectedBlock(
                  'Injected World State',
                  Globe,
                  'text-emerald-500',
                  texts.worldState,
                )}
              {/if}
              {#if texts.lorebook}
                {@render injectedBlock(
                  'Injected Lorebook Block',
                  BookOpen,
                  'text-purple-500',
                  texts.lorebook,
                )}
              {/if}
              <!-- Memory selects no entries, so the block is its whole view here. -->
              {#if texts.memory}
                {@render injectedBlock('Injected Memory', Brain, 'text-sky-500', texts.memory)}
              {/if}
            {/if}
          </div>
        {/if}
      </div>
    </ScrollArea>
  </ResponsiveModal.Content>
</ResponsiveModal.Root>

{#if duplicatesOpen}
  <DuplicatesModal onClose={() => (duplicatesOpen = false)} />
{/if}
