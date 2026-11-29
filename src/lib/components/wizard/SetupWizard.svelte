<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { WizardStore } from '#lib/stores/wizard/wizard.svelte.ts'
  import * as ResponsiveModal from '#lib/components/ui/responsive-modal/index.ts'
  import { releaseOrphanScrollLock, blurFocusedElement } from '#lib/utils/scrollLock.ts'
  import { MODAL_CLOSE_TRANSITION_MS } from '#lib/constants/layout.ts'
  import { createIsMobile } from '#lib/hooks/is-mobile.svelte.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { ChevronLeft, ChevronRight, Play, X } from '@lucide/svelte'
  import { ui } from '#lib/stores/ui.svelte.ts'
  import { lorebookVault } from '#lib/stores/lorebookVault.svelte.ts'
  import { characterVault } from '#lib/stores/characterVault.svelte.ts'
  import { hasRequiredCredentials } from '#lib/services/ai/image/index.ts'
  import {
    resolveNarratorSettingAvailability,
    type NarratorSettingReasons,
  } from '#lib/services/context/index.ts'
  import type { VaultCharacter } from '#lib/types/index.ts'
  import type { StoryTemplate } from '#lib/services/storyTemplate/index.ts'

  import DiscardConfirm from '#lib/components/shared/DiscardConfirm.svelte'
  import { beginStoryBlocker } from '#lib/components/wizard/beginStory.ts'
  import { cn } from '#lib/utils/cn.ts'
  import RulesCreation from '#lib/components/rules/RulesCreation.svelte'
  import { defaultStoryRules } from '#lib/services/rules/index.ts'
  import { PendingQuestion } from '#lib/components/shared/pendingQuestion.svelte.ts'

  // Step components
  import {
    Step1Mode,
    StepPackSelection,
    Step2Lorebook,
    Step3Setting,
    Step4Characters,
    Step5SupportingCast,
    Step6Portraits,
    Step7WritingStyle,
    Step8Opening,
  } from './steps'

  interface Props {
    onClose: () => void
    /** An existing story to start from; read once, when the wizard mounts. */
    template?: StoryTemplate | null
  }

  let { onClose, template = null }: Props = $props()

  const isMobile = createIsMobile()

  let isOpen = $state(true)
  const exitQuestion = new PendingQuestion()

  /**
   * A close driven from this side never reaches `vaul`'s restore, and `onClose()` unmounts
   * the component, so the teardown is done by hand. See `#lib/utils/scrollLock.ts`.
   */
  function handleClose() {
    blurFocusedElement(isMobile.current)
    isOpen = false
    setTimeout(() => {
      releaseOrphanScrollLock()
      onClose()
    }, MODAL_CLOSE_TRANSITION_MS)
  }

  onDestroy(() => {
    releaseOrphanScrollLock()
    exitQuestion.answer(false)
  })

  // Initialize Wizard Store
  const wizard = new WizardStore(() => handleClose())
  untrack(() => {
    if (template) wizard.applyTemplate(template)
  })

  /**
   * Past the first step the wizard holds answers that exist nowhere else, so a stray tap on
   * the backdrop has to be confirmed instead of silently discarding them.
   */
  const guardDismiss = $derived(wizard.currentStep > 1 && !wizard.isCreatingStory)

  /**
   * A drawer swipe has no event to intercept, so it is switched off rather than confirmed;
   * the header's close button is the deliberate way out on mobile.
   */
  const allowSwipeDismiss = $derived(!guardDismiss && !wizard.isCreatingStory)

  async function requestDismiss() {
    if (guardDismiss) {
      const confirmed = await exitQuestion.ask({
        title: 'Discard this story?',
        description: 'Everything you have filled in so far will be lost.',
      })
      if (!confirmed) return
    }
    handleClose()
  }

  // Auto-link embedded lorebook when selecting a vault character
  function autoLinkCharacterLorebook(char: VaultCharacter, isProtagonist = false) {
    const linkedId = (char.metadata as Record<string, unknown>)?.linkedLorebookId as
      string | undefined
    if (!linkedId) return
    if (isProtagonist) wizard.setProtagonistLinkedLorebook(linkedId)
    const lorebook = lorebookVault.getById(linkedId)
    if (!lorebook) return
    const alreadyAdded = wizard.narrative.importedLorebooks.some((lb) => lb.vaultId === linkedId)
    if (alreadyAdded) return
    wizard.narrative.addLorebookFromVault(lorebook)
    ui.showToast(`Added embedded lorebook: ${lorebook.name}`, 'info')
  }

  // Resolve linkedLorebookId from a vault character ID
  function getLinkedLorebookIdFromVaultCharacter(vaultCharId: string): string | undefined {
    const char = characterVault.getById(vaultCharId)
    if (!char) return undefined
    return (char.metadata as Record<string, unknown>)?.linkedLorebookId as string | undefined
  }

  // Check if image generation is enabled and configured
  const imageGenerationEnabled = $derived.by(() => {
    return hasRequiredCredentials()
  })

  // Step Titles
  const stepTitles = [
    'Choose Your Mode',
    'Prompt Pack',
    'World & Setting',
    'Create Your Character',
    'Supporting Cast (Optional)',
    'Import Lorebook (Optional)',
    'Character Portraits (Optional)',
    'Writing Style',
    'Generate Opening',
  ]

  // Load packs when entering step 2
  $effect(() => {
    if (wizard.currentStep === 2) {
      wizard.loadPacks()
    }
  })

  let narratorSettings = $state<NarratorSettingReasons>({})
  $effect(() => {
    const packId = wizard.selectedPackId
    const mode = wizard.narrative.selectedMode
    let cancelled = false
    // A failed lookup leaves both controls enabled rather than locking them on a read error.
    resolveNarratorSettingAvailability(packId, mode, wizard.promptOverride)
      .then((reasons) => {
        if (!cancelled) narratorSettings = reasons
      })
      .catch((error) => {
        console.warn('[SetupWizard] Narrator setting check failed:', error)
        if (!cancelled) narratorSettings = {}
      })
    return () => {
      cancelled = true
    }
  })

  const beginBlocker = $derived(
    beginStoryBlocker({
      title: wizard.narrative.storyTitle,
      opening: wizard.narrative.generatedOpening
        ? 'generated'
        : wizard.narrative.manualOpeningText.trim()
          ? 'written'
          : wizard.character.selectedGreeting
            ? 'imported'
            : null,
      startIsValid: wizard.narrative.startingTime !== null,
      busy: wizard.narrative.isGeneratingOpening
        ? 'generating'
        : wizard.narrative.isRefiningOpening
          ? 'refining'
          : wizard.narrative.isEditingOpening
            ? 'editing'
            : null,
    }),
  )
</script>

<ResponsiveModal.Root
  open={isOpen}
  dismissible={allowSwipeDismiss}
  onOpenChange={(open) => !open && !wizard.isCreatingStory && handleClose()}
>
  <!-- One height for every step: the dialog sized itself to each, so the footer and the progress
       bar moved under the cursor as the reader walked through it. -->
  <ResponsiveModal.Content
    class="flex h-full flex-col gap-0 p-0 sm:h-[90vh] sm:max-w-3xl"
    interactOutsideBehavior={wizard.isCreatingStory ? 'ignore' : 'close'}
    escapeKeydownBehavior={wizard.isCreatingStory ? 'ignore' : 'close'}
    onInteractOutside={(e: PointerEvent) => {
      e.preventDefault()
      void requestDismiss()
    }}
    onEscapeKeydown={(e: KeyboardEvent) => {
      e.preventDefault()
      if (exitQuestion.open) exitQuestion.answer(false)
      else void requestDismiss()
    }}
  >
    <!-- Header -->
    <div class="flex flex-col border-b p-4 pb-4" inert={exitQuestion.open}>
      <div class="mb-4 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <ResponsiveModal.Title class="text-xl">
            {template ? 'Clone Story' : 'Create New Story'}
          </ResponsiveModal.Title>
          <ResponsiveModal.Description>
            Step {wizard.currentStep} of {wizard.totalSteps}: {stepTitles[wizard.currentStep - 1]}
          </ResponsiveModal.Description>
        </div>
        <Button
          variant="ghost"
          class="text-muted-foreground hover:text-foreground h-9 w-9 shrink-0 p-0"
          title="Close wizard"
          disabled={wizard.isCreatingStory}
          onclick={requestDismiss}
        >
          <X class="h-5 w-5" />
        </Button>
      </div>

      <!-- Progress Bar -->
      <div class="flex gap-1">
        {#each Array(wizard.totalSteps) as _, i (i)}
          <div
            class="h-1.5 flex-1 rounded-full transition-colors {i === wizard.currentStep - 1
              ? 'bg-primary'
              : ''} {i < wizard.currentStep - 1 ? 'bg-primary/40' : ''} {i > wizard.currentStep - 1
              ? 'bg-muted'
              : ''}"
          ></div>
        {/each}
      </div>
    </div>

    <!-- Content -->
    <div class="min-h-0 flex-1 overflow-y-auto p-4" inert={exitQuestion.open}>
      {#if wizard.currentStep === 1}
        <Step1Mode
          selectedMode={wizard.narrative.selectedMode}
          onModeChange={(mode) => (wizard.narrative.selectedMode = mode)}
          rulesEnabled={!!wizard.narrative.rules}
          onRulesChange={(on) => {
            wizard.narrative.rules = on ? defaultStoryRules() : null
          }}
        />
      {:else if wizard.currentStep === 2}
        <StepPackSelection
          availablePacks={wizard.availablePacks}
          selectedPackId={wizard.selectedPackId}
          packVariables={wizard.packVariables}
          variableValues={wizard.customVariableValues}
          onSelectPack={(packId) => wizard.selectPack(packId)}
          onVariableChange={(name, value) => wizard.setVariableValue(name, value)}
        />
      {:else if wizard.currentStep === 3}
        <Step3Setting
          settingSeed={wizard.setting.settingSeed}
          expandedSetting={wizard.setting.expandedSettingDisplay}
          settingElaborationGuidance={wizard.setting.settingElaborationGuidance}
          isExpandingSetting={wizard.setting.isExpandingSetting}
          isRefiningSetting={wizard.setting.isRefiningSetting}
          settingError={wizard.setting.settingError}
          isEditingSetting={wizard.setting.isEditingSetting}
          selectedScenarioId={wizard.setting.selectedScenarioId}
          loadedVaultScenario={wizard.setting.loadedVaultScenario}
          importedCardNpcs={wizard.character.importedCardNpcs}
          cardImportError={wizard.character.cardImportError}
          isImportingCard={wizard.character.isImportingCard}
          savedScenarioToVaultConfirm={wizard.setting.savedScenarioToVaultConfirm}
          showScenarioVaultPicker={wizard.setting.showScenarioVaultPicker}
          customGenre={wizard.narrative.customGenre}
          onSettingSeedChange={(v) => (wizard.setting.settingSeed = v)}
          onGuidanceChange={(v) => (wizard.setting.settingElaborationGuidance = v)}
          onCustomGenreChange={(v) => wizard.narrative.setCustomGenre(v)}
          onUseAsIs={() => wizard.setting.useSettingAsIs()}
          onExpandSetting={() =>
            wizard.setting.expandSetting(
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
              wizard.narrative.importedEntries,
            )}
          onExpandFurther={() =>
            wizard.setting.expandSettingFurther(
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
              wizard.narrative.importedEntries,
            )}
          onEditSetting={() => wizard.setting.editSetting()}
          onCancelEdit={() => wizard.setting.cancelSettingEdit()}
          onSelectScenario={(id) => wizard.selectScenario(id)}
          onClearCardImport={() => wizard.clearCardImport()}
          onSaveToVault={() =>
            wizard.setting.saveScenarioToVault(
              wizard.narrative.storyTitle,
              wizard.character.supportingCharacters,
              wizard.character.cardImportedFirstMessage,
              wizard.character.cardImportedAlternateGreetings,
            )}
          onShowVaultPickerChange={(show) => (wizard.setting.showScenarioVaultPicker = show)}
          onSelectFromVault={(s) => wizard.selectScenarioFromVault(s)}
          cardImportFileInputRef={(el) => (wizard.character.cardImportFileInput = el)}
          scenarioCarouselRef={() => {
            /* managed locally if needed, or in store */
          }}
          onCarouselScroll={() => {
            /* managed locally */
          }}
          onNavigateToVault={() => {
            ui.setActivePanel('vault')
            ui.setVaultTab('scenarios')
            onClose()
          }}
        />
      {:else if wizard.currentStep === 4}
        <Step4Characters
          selectedMode={wizard.narrative.selectedMode}
          expandedSetting={wizard.setting.expandedSettingDisplay}
          protagonist={wizard.character.protagonistDisplay}
          manualCharacterName={wizard.character.manualCharacterName}
          manualCharacterDescription={wizard.character.manualCharacterDescription}
          manualCharacterBackground={wizard.character.manualCharacterBackground}
          manualCharacterMotivation={wizard.character.manualCharacterMotivation}
          manualCharacterTraits={wizard.character.manualCharacterTraits}
          characterElaborationGuidance={wizard.character.characterElaborationGuidance}
          isGeneratingProtagonist={wizard.character.isGeneratingProtagonist}
          isExpandingCharacter={wizard.character.isExpandingCharacter}
          isRefiningCharacter={wizard.character.isRefiningCharacter}
          protagonistError={wizard.character.protagonistError}
          savedToVaultConfirm={wizard.character.savedToVaultConfirm}
          onManualNameChange={(v) => (wizard.character.manualCharacterName = v)}
          onManualDescriptionChange={(v) => (wizard.character.manualCharacterDescription = v)}
          onManualBackgroundChange={(v) => (wizard.character.manualCharacterBackground = v)}
          onManualMotivationChange={(v) => (wizard.character.manualCharacterMotivation = v)}
          onManualTraitsChange={(v) => (wizard.character.manualCharacterTraits = v)}
          onCharacterGuidanceChange={(v) => (wizard.character.characterElaborationGuidance = v)}
          onUseManualCharacter={() => wizard.character.useManualCharacter()}
          onElaborateCharacter={() =>
            wizard.character.elaborateCharacter(
              wizard.setting.expandedSetting,
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
            )}
          onElaborateCharacterFurther={() =>
            wizard.character.elaborateCharacterFurther(
              wizard.setting.expandedSetting,
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
            )}
          onGenerateProtagonist={() =>
            wizard.character.generateProtagonist(
              wizard.setting.expandedSetting!,
              wizard.narrative.selectedGenre,
              wizard.narrative.selectedMode,
              wizard.narrative.selectedPOV,
              wizard.narrative.customGenre,
            )}
          onSaveToVault={() =>
            wizard.character.handleSaveProtagonistToVault(
              wizard.image.protagonistVisualDescriptors,
              wizard.image.protagonistPortrait,
            )}
          onSelectProtagonistFromVault={(c) => {
            wizard.character.handleSelectProtagonistFromVault(
              c,
              (v) => (wizard.image.protagonistVisualDescriptors = v),
              (v) => (wizard.image.protagonistPortrait = v),
            )
            autoLinkCharacterLorebook(c, true)
          }}
          onNavigateToVault={() => {
            ui.setActivePanel('vault')
            ui.setVaultTab('characters')
            onClose()
          }}
        />
        {#if wizard.narrative.rulesRuleset}
          <div class="mt-4">
            <RulesCreation
              ruleset={wizard.narrative.rulesRuleset}
              choices={wizard.narrative.rulesChoices}
              onChoicesChange={(choices) => {
                wizard.narrative.rulesChoices = choices
              }}
            />
          </div>
        {/if}
      {:else if wizard.currentStep === 5}
        <Step5SupportingCast
          protagonist={wizard.character.protagonistDisplay}
          supportingCharacters={wizard.character.supportingCharactersDisplay}
          showSupportingCharacterForm={wizard.character.showSupportingCharacterForm}
          editingSupportingCharacterIndex={wizard.character.editingSupportingCharacterIndex}
          supportingCharacterName={wizard.character.supportingCharacterName}
          supportingNameTaken={wizard.character.supportingNameTaken}
          supportingCharacterRole={wizard.character.supportingCharacterRole}
          supportingCharacterDescription={wizard.character.supportingCharacterDescription}
          supportingCharacterRelationship={wizard.character.supportingCharacterRelationship}
          supportingCharacterTraits={wizard.character.supportingCharacterTraits}
          supportingCharacterGuidance={wizard.character.supportingCharacterGuidance}
          isGeneratingCharacters={wizard.character.isGeneratingCharacters}
          isElaboratingSupportingCharacter={wizard.character.isElaboratingSupportingCharacter}
          onSupportingNameChange={(v) => (wizard.character.supportingCharacterName = v)}
          onSupportingRoleChange={(v) => (wizard.character.supportingCharacterRole = v)}
          onSupportingDescriptionChange={(v) =>
            (wizard.character.supportingCharacterDescription = v)}
          onSupportingRelationshipChange={(v) =>
            (wizard.character.supportingCharacterRelationship = v)}
          onSupportingTraitsChange={(v) => (wizard.character.supportingCharacterTraits = v)}
          onSupportingGuidanceChange={(v) => (wizard.character.supportingCharacterGuidance = v)}
          onOpenSupportingForm={() => wizard.character.openSupportingCharacterForm()}
          onEditSupportingCharacter={(i) => wizard.character.editSupportingCharacter(i)}
          onCancelSupportingForm={() => wizard.character.cancelSupportingCharacterForm()}
          onUseSupportingAsIs={() => wizard.character.useSupportingCharacterAsIs()}
          onElaborateSupportingCharacter={() =>
            wizard.character.elaborateSupportingCharacter(
              wizard.setting.expandedSetting,
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
            )}
          onDeleteSupportingCharacter={(i) => {
            const char = wizard.character.supportingCharacters[i]
            if (char?.vaultId) {
              const linkedId = getLinkedLorebookIdFromVaultCharacter(char.vaultId)
              if (linkedId) wizard._removeLinkedLorebook(linkedId)
            }
            wizard.character.deleteSupportingCharacter(i)
          }}
          onGenerateCharacters={() =>
            wizard.character.generateCharacters(
              wizard.setting.expandedSetting!,
              wizard.narrative.selectedGenre,
              wizard.narrative.customGenre,
            )}
          onSelectSupportingFromVault={(c) => {
            const added = wizard.character.handleSelectSupportingFromVault(
              c,
              (name, v) => (wizard.image.supportingCharacterVisualDescriptors[name] = v),
              (name, v) => (wizard.image.supportingCharacterPortraits[name] = v),
            )
            if (added) autoLinkCharacterLorebook(c)
            else ui.showToast(`${c.name} is already in the cast`, 'error')
          }}
          onNavigateToVault={() => {
            ui.setActivePanel('vault')
            ui.setVaultTab('characters')
            onClose()
          }}
        />
      {:else if wizard.currentStep === 6}
        <Step2Lorebook
          importedLorebooks={wizard.narrative.importedLorebooks}
          importError={wizard.narrative.importError}
          onSelectFromVault={(l) => wizard.narrative.addLorebookFromVault(l)}
          onRemoveLorebook={(id) => wizard.narrative.removeLorebook(id)}
          onToggleExpanded={(id) => wizard.narrative.toggleLorebookExpanded(id)}
          onClearAll={() => wizard.narrative.clearAllLorebooks()}
          onNavigateToVault={() => {
            ui.setActivePanel('vault')
            ui.setVaultTab('lorebooks')
            onClose()
          }}
        />
      {:else if wizard.currentStep === 7}
        <Step6Portraits
          protagonist={wizard.character.protagonist}
          supportingCharacters={wizard.character.supportingCharacters}
          {imageGenerationEnabled}
          protagonistVisualDescriptors={wizard.image.protagonistVisualDescriptors}
          protagonistPortrait={wizard.image.protagonistPortrait}
          isGeneratingProtagonistPortrait={wizard.image.isGeneratingProtagonistPortrait}
          isUploadingProtagonistPortrait={wizard.image.isUploadingProtagonistPortrait}
          supportingCharacterVisualDescriptors={wizard.image.supportingCharacterVisualDescriptors}
          supportingCharacterPortraits={wizard.image.supportingCharacterPortraits}
          generatingPortraitName={wizard.image.generatingPortraitName}
          uploadingCharacterName={wizard.image.uploadingCharacterName}
          portraitError={wizard.image.portraitError}
          onProtagonistDescriptorsChange={(v) => (wizard.image.protagonistVisualDescriptors = v)}
          onGenerateProtagonistPortrait={() =>
            wizard.image.generateProtagonistPortrait(wizard.character.protagonist)}
          onRemoveProtagonistPortrait={() => wizard.image.removeProtagonistPortrait()}
          onProtagonistPortraitUpload={(e) => wizard.image.handleProtagonistPortraitUpload(e)}
          onSupportingDescriptorsChange={(name, v) => {
            wizard.image.supportingCharacterVisualDescriptors[name] = v
            // Force reactivity if needed, but rune should handle it if object mutation is detected or reassigned
            wizard.image.supportingCharacterVisualDescriptors = {
              ...wizard.image.supportingCharacterVisualDescriptors,
            }
          }}
          onGenerateSupportingPortrait={(name) =>
            wizard.image.generateSupportingCharacterPortrait(
              name,
              wizard.character.supportingCharacters,
            )}
          onRemoveSupportingPortrait={(name) =>
            wizard.image.removeSupportingCharacterPortrait(name)}
          onSupportingPortraitUpload={(e, name) =>
            wizard.image.handleSupportingCharacterPortraitUpload(e, name)}
        />
      {:else if wizard.currentStep === 8}
        <Step7WritingStyle
          selectedPOV={wizard.narrative.selectedPOV}
          selectedTense={wizard.narrative.selectedTense}
          tone={wizard.narrative.tone}
          visualProseMode={wizard.narrative.visualProseMode}
          {imageGenerationEnabled}
          onPOVChange={(v) => (wizard.narrative.selectedPOV = v)}
          onTenseChange={(v) => (wizard.narrative.selectedTense = v)}
          onToneChange={(v) => (wizard.narrative.tone = v)}
          onVisualProseModeChange={(v) => (wizard.narrative.visualProseMode = v)}
          imageGenerationMode={wizard.narrative.imageGenerationMode}
          onImageGenerationModeChange={(v) => (wizard.narrative.imageGenerationMode = v)}
          backgroundImagesEnabled={wizard.narrative.backgroundImagesEnabled}
          referenceMode={wizard.narrative.referenceMode}
          targetLength={wizard.narrative.targetLength}
          narratorReinforcement={wizard.narrative.narratorReinforcement}
          onBackgroundImagesEnabledChange={(v) => (wizard.narrative.backgroundImagesEnabled = v)}
          onReferenceModeChange={(v) => (wizard.narrative.referenceMode = v)}
          onTargetLengthChange={(v) => (wizard.narrative.targetLength = v)}
          onNarratorReinforcementChange={(v) => (wizard.narrative.narratorReinforcement = v)}
          targetLengthDisabledReason={narratorSettings.targetResponseLength}
          narratorReinforcementDisabledReason={narratorSettings.narratorReinforcement}
        />
      {:else if wizard.currentStep === 9}
        <Step8Opening
          storyTitle={wizard.narrative.storyTitle}
          openingGuidance={wizard.narrative.openingGuidance}
          generatedOpening={wizard.narrative.generatedOpeningDisplay}
          isGeneratingOpening={wizard.narrative.isGeneratingOpening}
          isRefiningOpening={wizard.narrative.isRefiningOpening}
          isEditingOpening={wizard.narrative.isEditingOpening}
          openingDraft={wizard.narrative.openingDraft}
          openingError={wizard.narrative.openingError}
          manualOpeningText={wizard.narrative.manualOpeningText}
          importedStartText={wizard.narrative.importedStartText}
          manualStartText={wizard.narrative.manualStartText}
          guidanceStartText={wizard.narrative.guidanceStartText}
          resultStartText={wizard.narrative.resultStartText}
          resultStartSource={wizard.narrative.resultStartSource}
          openingReceivesStart={wizard.narrative.openingReceivesStart}
          cardImportedFirstMessage={wizard.character.cardImportedFirstMessage}
          cardImportedStartingTime={wizard.character.cardImportedStartingTime}
          cardImportedAlternateGreetings={wizard.character.cardImportedAlternateGreetings}
          selectedGreetingIndex={wizard.character.selectedGreetingIndex}
          selectedMode={wizard.narrative.selectedMode}
          selectedGenre={wizard.narrative.selectedGenre}
          customGenre={wizard.narrative.customGenre}
          selectedPOV={wizard.narrative.selectedPOV}
          selectedTense={wizard.narrative.selectedTense}
          expandedSetting={wizard.setting.expandedSettingDisplay}
          protagonist={wizard.character.protagonistDisplay}
          importedEntriesCount={wizard.narrative.importedEntries.length}
          onTitleChange={(v) => (wizard.narrative.storyTitle = v)}
          onImportedStartChange={(v) => (wizard.narrative.importedStartText = v)}
          onManualStartChange={(v) => (wizard.narrative.manualStartText = v)}
          onGuidanceStartChange={(v) => (wizard.narrative.guidanceStartText = v)}
          onResultStartChange={(v) => (wizard.narrative.resultStartText = v)}
          onCheckStartReception={() => void wizard.narrative.checkOpeningReceivesStart()}
          onGuidanceChange={(v) => (wizard.narrative.openingGuidance = v)}
          onSelectedGreetingChange={(v) => wizard.selectGreeting(v)}
          onGenerateOpening={() => wizard.generateOpeningScene()}
          onRefineOpening={() => wizard.refineOpeningScene()}
          onStartEdit={() => wizard.narrative.startOpeningEdit()}
          onCancelEdit={() => wizard.narrative.cancelOpeningEdit()}
          onSaveEdit={() => wizard.narrative.saveOpeningEdit()}
          onDraftChange={(v) => (wizard.narrative.openingDraft = v)}
          onUseCardOpening={() => wizard.useCardOpening()}
          onClearCardOpening={() => wizard.clearCardImport()}
          onManualOpeningChange={(v) => (wizard.narrative.manualOpeningText = v)}
          onClearGenerated={() => wizard.narrative.clearGeneratedOpening()}
        />
      {/if}
    </div>

    <!-- Footer Navigation -->
    {#if wizard.currentStep === wizard.totalSteps && beginBlocker}
      <p class="shrink-0 border-t px-4 pt-3 text-right text-sm text-amber-400" role="status">
        {beginBlocker}
      </p>
    {/if}
    <div
      class={cn(
        'flex shrink-0 justify-between p-4',
        !(wizard.currentStep === wizard.totalSteps && beginBlocker) && 'border-t',
      )}
      inert={exitQuestion.open}
    >
      {#if wizard.currentStep > 1}
        <Button variant="secondary" class="gap-1 pl-2" onclick={() => wizard.prevStep()}>
          <ChevronLeft class="h-4 w-4" />
          Back
        </Button>
      {:else}
        <div></div>
      {/if}

      {#if wizard.currentStep === wizard.totalSteps}
        <Button
          variant="default"
          class="flex items-center gap-2"
          onclick={() => wizard.createStory()}
          disabled={beginBlocker !== null}
        >
          <Play class="h-4 w-4" />
          Begin Story
        </Button>
      {:else}
        <Button
          variant="default"
          class="gap-1 pr-2.5"
          onclick={() => wizard.nextStep()}
          disabled={!wizard.canProceed()}
        >
          Next
          <ChevronRight class="h-4 w-4" />
        </Button>
      {/if}
    </div>

    <DiscardConfirm question={exitQuestion} />
  </ResponsiveModal.Content>
</ResponsiveModal.Root>
