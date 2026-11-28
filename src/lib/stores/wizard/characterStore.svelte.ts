import { type Genre, scenarioService } from '#lib/services/ai/wizard/ScenarioService.ts'
import { aiService } from '#lib/services/ai/index.ts'
import { TranslationService } from '#lib/services/ai/utils/TranslationService.ts'
import { settings } from '#lib/stores/settings.svelte.ts'
import { characterVault } from '#lib/stores/characterVault.svelte.ts'
import type { StoryMode, POV, TimeTracker, VaultCharacter } from '#lib/types/index.ts'
import { descriptorsToString, stringToDescriptors } from '#lib/utils/visualDescriptors.ts'
import { parseTerms, sameEntityName, uniqueTerms } from '#lib/utils/text.ts'
import { CharacterCardImport } from '#lib/services/characterCardImport/index.ts'
import type {
  ExpandedSetting,
  GeneratedCharacter,
  GeneratedProtagonist,
} from '#lib/services/ai/sdk/index.ts'
import { SvelteSet } from 'svelte/reactivity'

export class CharacterStore {
  /** The pack the wizard has selected; read live, since the user can change it mid-wizard. */
  private packId: () => string | undefined

  private onSupportingRename: (from: string, to: string) => void

  constructor(
    packId: () => string | undefined,
    onSupportingRename: (from: string, to: string) => void,
  ) {
    this.packId = packId
    this.onSupportingRename = onSupportingRename
  }

  // Protagonist State
  protagonist = $state<GeneratedProtagonist | null>(null)
  protagonistTranslated = $state<GeneratedProtagonist | null>(null)
  isGeneratingProtagonist = $state(false)
  isExpandingCharacter = $state(false)
  isRefiningCharacter = $state(false)
  protagonistError = $state<string | null>(null)

  // Manual Input State
  manualCharacterName = $state('')
  manualCharacterDescription = $state('')
  manualCharacterBackground = $state('')
  manualCharacterMotivation = $state('')
  manualCharacterTraits = $state<string[]>([])
  showManualInput = $state(true)
  characterElaborationGuidance = $state('')

  // Supporting Characters State
  supportingCharacters = $state<GeneratedCharacter[]>([])
  supportingCharactersTranslated = $state<GeneratedCharacter[]>([])
  isGeneratingCharacters = $state(false)

  // Supporting Character Form State
  showSupportingCharacterForm = $state(false)
  editingSupportingCharacterIndex = $state<number | null>(null)
  supportingCharacterName = $state('')
  supportingCharacterRole = $state('')
  supportingCharacterDescription = $state('')
  supportingCharacterRelationship = $state('')
  supportingCharacterTraits = $state<string[]>([])
  isElaboratingSupportingCharacter = $state(false)
  supportingCharacterGuidance = $state('')
  supportingCharacterVaultId = $state<string | null>(null)

  /** Appearance and portraits are keyed by name, so two cast members cannot share one. */
  supportingNameTaken = $derived(this.isSupportingNameTaken(this.supportingCharacterName))

  // Vault Integration
  showProtagonistVaultPicker = $state(false)
  showSupportingVaultPicker = $state(false)
  savedToVaultConfirm = $state(false)

  // Card Import State
  isImportingCard = $state(false)
  cardImportError = $state<string | null>(null)
  importedCardNpcs = $state<GeneratedCharacter[]>([])
  cardImportFileInput: HTMLInputElement | null = null // DOM ref, maybe keep in component but logic needs access?
  // Stores these from card import for use in other steps (Setting/Opening)
  cardImportedTitle = $state<string | null>(null)
  cardImportedFirstMessage = $state<string | null>(null)
  cardImportedAlternateGreetings = $state<string[]>([])
  selectedGreetingIndex = $state<number>(0)
  /** The imported opening picked on the opening step: the first message or an alternate greeting. */
  selectedGreeting = $derived(
    (this.selectedGreetingIndex === 0
      ? this.cardImportedFirstMessage
      : this.cardImportedAlternateGreetings[this.selectedGreetingIndex - 1]
    )?.trim() || null,
  )
  /** A vault scenario's own start, kept beside its opening until the reader takes that opening. */
  cardImportedStartingTime = $state<TimeTracker | null>(null)

  // Also setting seed from card import
  importedSettingSeed = $state<string | null>(null)

  // Derived
  protagonistDisplay = $derived(this.protagonistTranslated ?? this.protagonist)
  supportingCharactersDisplay = $derived(
    this.supportingCharactersTranslated.length > 0
      ? this.supportingCharactersTranslated
      : this.supportingCharacters,
  )

  // Protagonist Actions
  async generateProtagonist(
    expandedSetting: ExpandedSetting,
    selectedGenre: Genre,
    selectedMode: StoryMode,
    selectedPOV: POV,
    customGenre?: string,
  ) {
    if (!expandedSetting || this.isGeneratingProtagonist) return

    this.isGeneratingProtagonist = true
    this.protagonistError = null

    try {
      this.protagonist = await scenarioService.generateProtagonist(
        this.packId(),
        expandedSetting,
        selectedGenre,
        selectedMode,
        selectedPOV,
        customGenre || undefined,
        settings.servicePresetAssignments['wizard:protagonistGeneration'],
      )

      await this.translateProtagonist()
    } catch (error) {
      console.error('Failed to generate protagonist:', error)
      this.protagonistError =
        error instanceof Error ? error.message : 'Failed to generate protagonist'
    } finally {
      this.isGeneratingProtagonist = false
    }
  }

  useManualCharacter() {
    if (!this.manualCharacterName.trim()) return

    this.protagonist = {
      name: this.manualCharacterName.trim(),
      description: this.manualCharacterDescription.trim() || 'A mysterious figure.',
      background: this.manualCharacterBackground.trim() || '',
      motivation: this.manualCharacterMotivation.trim() || '',
      traits: [...this.manualCharacterTraits],
    }
    this.showManualInput = false
  }

  editCharacter() {
    if (this.protagonist) {
      this.manualCharacterName = this.protagonist.name || ''
      this.manualCharacterDescription = this.protagonist.description || ''
      this.manualCharacterBackground = this.protagonist.background || ''
      this.manualCharacterMotivation = this.protagonist.motivation || ''
      this.manualCharacterTraits = uniqueTerms(this.protagonist.traits ?? [])
    }
    this.showManualInput = true
    this.protagonist = null
  }

  async elaborateCharacter(
    expandedSetting: ExpandedSetting | null,
    selectedGenre: Genre,
    customGenre?: string,
    useCurrentProtagonist: boolean = false,
  ) {
    if (this.isExpandingCharacter) return

    const sourceName =
      useCurrentProtagonist && this.protagonist
        ? this.protagonist.name
        : this.manualCharacterName.trim()
    const sourceDescription =
      useCurrentProtagonist && this.protagonist
        ? this.protagonist.description
        : this.manualCharacterDescription.trim()
    const sourceBackground =
      useCurrentProtagonist && this.protagonist
        ? this.protagonist.background
        : this.manualCharacterBackground.trim()
    const sourceMotivation =
      useCurrentProtagonist && this.protagonist
        ? this.protagonist.motivation
        : this.manualCharacterMotivation.trim()
    const sourceTraits =
      useCurrentProtagonist && this.protagonist
        ? this.protagonist.traits
        : this.manualCharacterTraits.length
          ? [...this.manualCharacterTraits]
          : undefined

    const hasInput = sourceName || sourceDescription || sourceBackground || sourceMotivation

    if (!hasInput) {
      this.protagonistError = 'Please enter at least some character details to elaborate on.'
      return
    }

    this.isExpandingCharacter = true
    this.protagonistError = null

    try {
      this.protagonist = await scenarioService.elaborateCharacter(
        this.packId(),
        {
          name: sourceName || undefined,
          description: sourceDescription || undefined,
          background: sourceBackground || undefined,
          motivation: sourceMotivation || undefined,
          traits: sourceTraits,
        },
        expandedSetting,
        selectedGenre,
        customGenre || undefined,
        settings.servicePresetAssignments['wizard:characterElaboration'],
        this.characterElaborationGuidance.trim() || undefined,
      )
      this.showManualInput = false
      this.characterElaborationGuidance = ''

      await this.translateProtagonist()
    } catch (error) {
      console.error('Failed to elaborate character:', error)
      this.protagonistError =
        error instanceof Error ? error.message : 'Failed to elaborate character'
    } finally {
      this.isExpandingCharacter = false
    }
  }

  async elaborateCharacterFurther(
    expandedSetting: ExpandedSetting | null,
    selectedGenre: Genre,
    customGenre?: string,
  ) {
    if (!this.protagonist || this.isRefiningCharacter) return

    this.isRefiningCharacter = true
    this.protagonistError = null

    try {
      this.protagonist = await scenarioService.refineCharacter(
        this.packId(),
        this.protagonist,
        expandedSetting,
        selectedGenre,
        customGenre || undefined,
        settings.servicePresetAssignments['wizard:characterRefinement'],
        this.characterElaborationGuidance.trim() || undefined,
      )
      this.characterElaborationGuidance = ''

      await this.translateProtagonist()
    } catch (error) {
      console.error('Failed to refine character:', error)
      this.protagonistError = error instanceof Error ? error.message : 'Failed to refine character'
    } finally {
      this.isRefiningCharacter = false
    }
  }

  // Supporting Character Actions
  async generateCharacters(
    expandedSetting: ExpandedSetting,
    selectedGenre: Genre,
    customGenre?: string,
  ) {
    if (!expandedSetting || !this.protagonist || this.isGeneratingCharacters) return

    this.isGeneratingCharacters = true

    try {
      this.supportingCharacters = await scenarioService.generateCharacters(
        this.packId(),
        expandedSetting,
        this.protagonist,
        selectedGenre,
        3,
        customGenre || undefined,
        settings.servicePresetAssignments['wizard:supportingCharacters'],
      )

      await this.translateSupportingCharacters()
    } catch (error) {
      console.error('Failed to generate characters:', error)
    } finally {
      this.isGeneratingCharacters = false
    }
  }

  openSupportingCharacterForm() {
    this.editingSupportingCharacterIndex = null
    this.supportingCharacterName = ''
    this.supportingCharacterRole = ''
    this.supportingCharacterDescription = ''
    this.supportingCharacterRelationship = ''
    this.supportingCharacterTraits = []
    this.showSupportingCharacterForm = true
    this.supportingCharacterVaultId = null
  }

  editSupportingCharacter(index: number) {
    const char = this.supportingCharacters[index]
    this.editingSupportingCharacterIndex = index
    this.supportingCharacterName = char.name
    this.supportingCharacterRole = char.role || ''
    this.supportingCharacterDescription = char.description
    this.supportingCharacterRelationship = char.relationship || ''
    this.supportingCharacterTraits = uniqueTerms(char.traits ?? [])
    this.showSupportingCharacterForm = true
  }

  cancelSupportingCharacterForm() {
    this.showSupportingCharacterForm = false
    this.editingSupportingCharacterIndex = null
    this.supportingCharacterName = ''
    this.supportingCharacterRole = ''
    this.supportingCharacterDescription = ''
    this.supportingCharacterRelationship = ''
    this.supportingCharacterTraits = []
    this.supportingCharacterGuidance = ''
    this.supportingCharacterVaultId = null
  }

  /** Whether adding, or renaming the edited character to, `name` would collide with another. */
  private isSupportingNameTaken(name: string): boolean {
    const next = name.trim()
    const index = this.editingSupportingCharacterIndex
    // An edit that keeps its name stays allowed, whatever else the cast already holds.
    if (!next || (index !== null && this.supportingCharacters[index]?.name === next)) return false
    return this.supportingCharacters.some(
      (c, i) => i !== index && (c.name === next || sameEntityName(c.name, next)),
    )
  }

  useSupportingCharacterAsIs() {
    if (!this.supportingCharacterName.trim() || this.supportingNameTaken) return

    const newChar: GeneratedCharacter = {
      name: this.supportingCharacterName.trim(),
      role: this.supportingCharacterRole.trim() || 'supporting',
      description: this.supportingCharacterDescription.trim() || '',
      relationship: this.supportingCharacterRelationship.trim() || '',
      traits: [...this.supportingCharacterTraits],
      vaultId: this.supportingCharacterVaultId ?? undefined,
    }

    this.saveSupportingCharacter(newChar)
    this.cancelSupportingCharacterForm()
  }

  /** Replaces the character being edited, or adds a new one. */
  private saveSupportingCharacter(next: GeneratedCharacter) {
    const index = this.editingSupportingCharacterIndex
    const previous = index === null ? undefined : this.supportingCharacters[index]
    if (index === null || !previous) {
      this.supportingCharacters = [...this.supportingCharacters, next]
      return
    }
    // A vault pick is someone else, who brings their own portrait.
    if (!next.vaultId && previous.name !== next.name) {
      this.onSupportingRename(previous.name, next.name)
    }
    this.supportingCharacters = this.supportingCharacters.with(index, next)
  }

  deleteSupportingCharacter(index: number) {
    this.supportingCharacters = this.supportingCharacters.filter((_, i) => i !== index)
  }

  async elaborateSupportingCharacter(
    expandedSetting: ExpandedSetting | null,
    selectedGenre: Genre,
    customGenre?: string,
  ) {
    if (this.isElaboratingSupportingCharacter) return

    const hasInput =
      this.supportingCharacterName.trim() ||
      this.supportingCharacterDescription.trim() ||
      this.supportingCharacterRelationship.trim()

    if (!hasInput || this.supportingNameTaken) return

    this.isElaboratingSupportingCharacter = true

    try {
      const elaborated = await scenarioService.elaborateCharacter(
        this.packId(),
        {
          name: this.supportingCharacterName.trim() || undefined,
          description: this.supportingCharacterDescription.trim() || undefined,
          background: this.supportingCharacterRelationship.trim() || undefined,
          motivation: this.supportingCharacterRole.trim() || undefined,
          traits: this.supportingCharacterTraits.length
            ? [...this.supportingCharacterTraits]
            : undefined,
        },
        expandedSetting,
        selectedGenre,
        customGenre || undefined,
        settings.servicePresetAssignments['wizard:characterElaboration'],
        this.supportingCharacterGuidance.trim() || undefined,
      )

      const newChar: GeneratedCharacter = {
        name: elaborated.name,
        role: this.supportingCharacterRole.trim() || 'supporting',
        description: elaborated.description,
        relationship: this.supportingCharacterRelationship.trim() || elaborated.background || '',
        traits: elaborated.traits || [],
      }

      if (this.isSupportingNameTaken(newChar.name)) {
        // Left in the form, so the result survives while the reader picks another name.
        this.supportingCharacterName = newChar.name
        this.supportingCharacterRole = newChar.role
        this.supportingCharacterDescription = newChar.description
        this.supportingCharacterRelationship = newChar.relationship
        this.supportingCharacterTraits = uniqueTerms(newChar.traits)
        return
      }

      this.saveSupportingCharacter(newChar)
      this.supportingCharacterGuidance = ''
      this.cancelSupportingCharacterForm()
    } catch (error) {
      console.error('Failed to elaborate supporting character:', error)
    } finally {
      this.isElaboratingSupportingCharacter = false
    }
  }

  // Vault Actions
  handleSelectProtagonistFromVault(
    vaultCharacter: VaultCharacter,
    visualDescriptorsSetter: (v: string) => void,
    portraitSetter: (v: string | null) => void,
  ) {
    this.manualCharacterName = vaultCharacter.name
    this.manualCharacterDescription = vaultCharacter.description || ''
    const metadata = (vaultCharacter.metadata as Record<string, any>) || {}
    this.manualCharacterBackground = (metadata.background as string) || ''
    this.manualCharacterMotivation = (metadata.motivation as string) || ''
    this.manualCharacterTraits = [...vaultCharacter.traits]
    visualDescriptorsSetter(descriptorsToString(vaultCharacter.visualDescriptors))
    portraitSetter(vaultCharacter.portrait)

    this.showProtagonistVaultPicker = false
    this.showManualInput = true
    this.useManualCharacter()
  }

  async handleSaveProtagonistToVault(visualDescriptors: string, portrait: string | null) {
    if (!this.manualCharacterName.trim()) return

    if (!characterVault.isLoaded) {
      await characterVault.load()
    }

    await characterVault.add({
      name: this.manualCharacterName.trim(),
      description: this.manualCharacterDescription.trim() || null,
      traits: [...this.manualCharacterTraits],
      visualDescriptors: stringToDescriptors(visualDescriptors),
      portrait: portrait,
      tags: [],
      favorite: false,
      source: 'manual',
      originalStoryId: null,
      metadata: {
        characterType: 'protagonist',
        background: this.manualCharacterBackground.trim() || null,
        motivation: this.manualCharacterMotivation.trim() || null,
      },
    })

    this.savedToVaultConfirm = true
    setTimeout(() => (this.savedToVaultConfirm = false), 2000)
  }

  handleSelectSupportingFromVault(
    vaultCharacter: VaultCharacter,
    visualDescriptorsSetter: (name: string, v: string) => void,
    portraitSetter: (name: string, v: string | null) => void,
  ): boolean {
    // Checked before the setters, which would overwrite the other character's images.
    if (this.isSupportingNameTaken(vaultCharacter.name)) return false

    this.supportingCharacterName = vaultCharacter.name
    const metadata = (vaultCharacter.metadata as Record<string, any>) || {}
    this.supportingCharacterRole = (metadata.role as string) || ''
    this.supportingCharacterDescription = vaultCharacter.description || ''
    this.supportingCharacterRelationship = (metadata.relationshipTemplate as string) || ''
    this.supportingCharacterTraits = [...vaultCharacter.traits]

    visualDescriptorsSetter(
      vaultCharacter.name,
      descriptorsToString(vaultCharacter.visualDescriptors),
    )
    portraitSetter(vaultCharacter.name, vaultCharacter.portrait)

    this.supportingCharacterVaultId = vaultCharacter.id

    this.showSupportingVaultPicker = false
    this.showSupportingCharacterForm = true
    this.useSupportingCharacterAsIs()
    return true
  }

  // Translation helpers
  async translateProtagonist() {
    const translationSettings = settings.translationSettings
    if (this.protagonist && TranslationService.shouldTranslate(translationSettings)) {
      try {
        const fields: Record<string, string> = {
          name: this.protagonist.name,
          description: this.protagonist.description,
        }

        if (this.protagonist.background) fields.background = this.protagonist.background
        if (this.protagonist.motivation) fields.motivation = this.protagonist.motivation
        if (this.protagonist.traits?.length) fields.traits = this.protagonist.traits.join(', ')

        const translated = await aiService.translateWizardBatch(
          fields,
          translationSettings.targetLanguage,
          this.packId(),
        )

        this.protagonistTranslated = {
          ...this.protagonist,
          name: translated.name || this.protagonist.name,
          description: translated.description || this.protagonist.description,
          background: translated.background || this.protagonist.background,
          motivation: translated.motivation || this.protagonist.motivation,
          traits: translated.traits ? parseTerms(translated.traits) : this.protagonist.traits,
        }
      } catch (translationError) {
        console.error('Protagonist translation failed (non-fatal):', translationError)
        this.protagonistTranslated = null
      }
    } else {
      this.protagonistTranslated = null
    }
  }

  async translateSupportingCharacters() {
    const translationSettings = settings.translationSettings
    if (
      this.supportingCharacters.length > 0 &&
      TranslationService.shouldTranslate(translationSettings)
    ) {
      try {
        this.supportingCharactersTranslated = await Promise.all(
          this.supportingCharacters.map((char) =>
            this.translateSupportingCharacter(char, translationSettings.targetLanguage),
          ),
        )
      } catch (translationError) {
        console.error('Supporting characters translation failed (non-fatal):', translationError)
        this.supportingCharactersTranslated = []
      }
    } else {
      this.supportingCharactersTranslated = []
    }
  }

  private async translateSupportingCharacter(
    char: GeneratedCharacter,
    targetLanguage: string,
  ): Promise<GeneratedCharacter> {
    const fields: Record<string, string> = {
      name: char.name,
      description: char.description,
    }

    if (char.role) fields.role = char.role
    if (char.relationship) fields.relationship = char.relationship
    if (char.traits?.length) fields.traits = char.traits.join(', ')

    const translated = await aiService.translateWizardBatch(fields, targetLanguage, this.packId())

    return {
      ...char,
      name: translated.name || char.name,
      description: translated.description || char.description,
      role: translated.role || char.role,
      relationship: translated.relationship || char.relationship,
      traits: translated.traits ? parseTerms(translated.traits) : char.traits,
    }
  }

  // Card Import
  async handleCardImport(file: File, selectedGenre: Genre) {
    this.cardImportError = null
    this.isImportingCard = true

    try {
      const content = await CharacterCardImport.readFile(file)
      const result = await CharacterCardImport.clean(this.packId(), content, selectedGenre)

      if (!result.success && result.errors.length > 0) {
        this.cardImportError = result.errors.join('; ')
      }

      if (result.settingSeed) {
        this.importedSettingSeed = result.settingSeed
      }

      if (result.npcs && result.npcs.length > 0) {
        this.supportingCharacters = [...this.supportingCharacters, ...result.npcs]
        this.importedCardNpcs = result.npcs
      }

      if (result.storyTitle) {
        this.cardImportedTitle = result.storyTitle
      }
      if (result.firstMessage) {
        this.cardImportedFirstMessage = result.firstMessage
        this.cardImportedAlternateGreetings = result.alternateGreetings || []
        this.selectedGreetingIndex = 0
      }

      if (this.cardImportFileInput) {
        this.cardImportFileInput.value = ''
      }
    } catch (err) {
      this.cardImportError = err instanceof Error ? err.message : 'Failed to import character card'
    } finally {
      this.isImportingCard = false
    }
  }

  clearCardImport() {
    if (this.importedCardNpcs.length > 0) {
      const importedNames = new SvelteSet(this.importedCardNpcs.map((n) => n.name))
      this.supportingCharacters = this.supportingCharacters.filter(
        (c) => !importedNames.has(c.name),
      )
    }
    this.importedCardNpcs = []
    this.cardImportError = null
    this.cardImportedTitle = null
    this.cardImportedFirstMessage = null
    this.cardImportedAlternateGreetings = []
    this.cardImportedStartingTime = null
    this.selectedGreetingIndex = 0
    this.importedSettingSeed = null

    if (this.cardImportFileInput) {
      this.cardImportFileInput.value = ''
    }
  }
}
