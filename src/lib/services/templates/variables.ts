/**
 * Variable Registry
 *
 * Manages variable definitions across three categories:
 * - system: Auto-filled by the application
 * - runtime: Injected by services at render time
 * - custom: User-defined variables in preset packs
 */

import type { VariableDefinition, VariableCategory } from './types'

/**
 * System variables - auto-filled by the application
 * These variables are always available in templates and are populated from story context.
 */
export const SYSTEM_VARIABLES: VariableDefinition[] = [
  {
    name: 'protagonistName',
    type: 'text',
    category: 'system',
    description: 'Name of the main character',
    required: true,
  },
  {
    name: 'currentLocation',
    type: 'text',
    category: 'system',
    description: 'Current story location',
    required: false,
  },
  {
    name: 'storyTime',
    type: 'text',
    category: 'system',
    description: 'Current in-story time',
    required: false,
  },
  {
    name: 'genre',
    type: 'text',
    category: 'system',
    description: 'Story genre',
    required: false,
  },
  {
    name: 'tone',
    type: 'text',
    category: 'system',
    description: 'Story tone/mood',
    required: false,
  },
  {
    name: 'settingDescription',
    type: 'text',
    category: 'system',
    description: 'World/setting description',
    required: false,
  },
  {
    name: 'themes',
    type: 'text',
    category: 'system',
    description: 'Story themes as comma-separated list',
    required: false,
  },
  {
    name: 'mode',
    type: 'enum',
    category: 'system',
    description: 'Story mode',
    required: true,
    enumValues: ['adventure', 'creative-writing'],
  },
  {
    name: 'pov',
    type: 'enum',
    category: 'system',
    description: 'Point of view',
    required: true,
    enumValues: ['first', 'second', 'third'],
  },
  {
    name: 'tense',
    type: 'enum',
    category: 'system',
    description: 'Narrative tense',
    required: true,
    enumValues: ['past', 'present'],
  },
  {
    name: 'targetResponseLength',
    type: 'enum',
    category: 'system',
    description: 'Response length',
    required: false,
    enumValues: ['dynamic', 'short', 'medium', 'long'],
  },
  {
    name: 'narratorReinforcement',
    type: 'enum',
    category: 'system',
    description: 'Narrator reinforcement',
    required: false,
    enumValues: ['full', 'minimal', 'none'],
  },
]

/**
 * Variable Registry class
 * Manages variable definitions with lookup and categorization capabilities.
 */
class VariableRegistry {
  private variables: Map<string, VariableDefinition>

  constructor() {
    this.variables = new Map()
    // Pre-populate with system variables
    this.registerMany(SYSTEM_VARIABLES)
  }

  /**
   * Register a single variable definition
   *
   * @param definition - Variable definition to register
   * @throws Error if variable name already registered (prevents duplicates)
   */
  register(definition: VariableDefinition): void {
    if (this.variables.has(definition.name)) {
      throw new Error(`Variable '${definition.name}' is already registered`)
    }
    this.variables.set(definition.name, definition)
  }

  /**
   * Register multiple variable definitions
   *
   * @param definitions - Array of variable definitions to register
   */
  registerMany(definitions: VariableDefinition[]): void {
    for (const definition of definitions) {
      this.register(definition)
    }
  }

  /**
   * Get a variable definition by name
   *
   * @param name - Variable name
   * @returns Variable definition or undefined if not found
   */
  get(name: string): VariableDefinition | undefined {
    return this.variables.get(name)
  }

  /**
   * Check if a variable is registered
   *
   * @param name - Variable name
   * @returns True if variable exists
   */
  has(name: string): boolean {
    return this.variables.has(name)
  }

  /**
   * Get all variables in a specific category
   *
   * @param category - Variable category (system, runtime, or custom)
   * @returns Array of variable definitions in that category
   */
  getByCategory(category: VariableCategory): VariableDefinition[] {
    return Array.from(this.variables.values()).filter((v) => v.category === category)
  }

  /**
   * Get all registered variable names
   *
   * @returns Array of all variable names
   */
  getAllNames(): string[] {
    return Array.from(this.variables.keys())
  }

  /**
   * Get all registered variable definitions
   *
   * @returns Array of all variable definitions
   */
  getAll(): VariableDefinition[] {
    return Array.from(this.variables.values())
  }

  /**
   * Clear all variable definitions
   * Useful for reinitialization.
   */
  clear(): void {
    this.variables.clear()
  }

  /**
   * Remove a single variable definition
   *
   * @param name - Variable name to remove
   */
  remove(name: string): void {
    this.variables.delete(name)
  }
}

/**
 * Runtime variables - injected by services at render time
 * These variables are populated by various AI services when building prompts.
 * Registered for autocomplete and validation in the template editor.
 */
export const RUNTIME_VARIABLES: VariableDefinition[] = [
  // === Narrative Service ===
  {
    name: 'recentContent',
    type: 'text',
    category: 'runtime',
    description: 'Recent story content for context',
    required: false,
  },
  {
    name: 'tieredContextBlock',
    type: 'text',
    category: 'runtime',
    description: 'Lorebook entries injected by tiered retrieval',
    required: false,
  },
  {
    name: 'chapterSummaries',
    type: 'text',
    category: 'runtime',
    description: 'Formatted chapter summaries block',
    required: false,
  },
  {
    name: 'styleReviewEntries',
    type: 'number',
    category: 'runtime',
    description: 'How many entries the style review read; 0 without a review',
    required: false,
  },
  {
    name: 'stylePatterns',
    type: 'list',
    category: 'runtime',
    description:
      'Overused patterns from the style review, each with phrase, frequency, severity, issue, fix and alternatives',
    required: false,
  },
  {
    name: 'styleAssessment',
    type: 'text',
    category: 'runtime',
    description: "The style review's overall assessment; empty without one",
    required: false,
  },
  {
    name: 'retrievedChapterContext',
    type: 'text',
    category: 'runtime',
    description: 'Retrieved chapter context from memory',
    required: false,
  },
  {
    name: 'inlineImageInstructions',
    type: 'text',
    category: 'runtime',
    description: 'Instructions for inline image generation',
    required: false,
  },
  {
    name: 'visualProseInstructions',
    type: 'text',
    category: 'runtime',
    description: 'Instructions for visual prose mode',
    required: false,
  },
  {
    name: 'visualProseMode',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether visual prose mode is enabled',
    required: false,
  },
  {
    name: 'inlineImageMode',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether inline image mode is enabled',
    required: false,
  },

  // === Classifier Service ===
  {
    name: 'entityCounts',
    type: 'text',
    category: 'runtime',
    description: 'Count of existing entities (characters, locations, items)',
    required: false,
  },
  {
    name: 'currentTimeInfo',
    type: 'text',
    category: 'runtime',
    description: 'Current in-story time information',
    required: false,
  },
  {
    name: 'chatHistoryBlock',
    type: 'text',
    category: 'runtime',
    description: 'Formatted chat history block',
    required: false,
  },
  {
    name: 'inputLabel',
    type: 'text',
    category: 'runtime',
    description: 'Label for user input (Player Action or Author Direction)',
    required: false,
  },
  {
    name: 'userAction',
    type: 'text',
    category: 'runtime',
    description: 'The user action or direction text',
    required: false,
  },
  {
    name: 'narrativeResponse',
    type: 'text',
    category: 'runtime',
    description: 'The narrative response text',
    required: false,
  },
  {
    name: 'existingCharacters',
    type: 'text',
    category: 'runtime',
    description: 'Known character list for classification',
    required: false,
  },
  {
    name: 'existingLocations',
    type: 'text',
    category: 'runtime',
    description: 'Known location list for classification',
    required: false,
  },
  {
    name: 'existingItems',
    type: 'text',
    category: 'runtime',
    description: 'Known item list for classification',
    required: false,
  },
  {
    name: 'existingBeats',
    type: 'text',
    category: 'runtime',
    description: 'Known story beat list for classification',
    required: false,
  },
  {
    name: 'storyBeatTypes',
    type: 'text',
    category: 'runtime',
    description: 'Available story beat type values',
    required: false,
  },
  {
    name: 'itemLocationOptions',
    type: 'text',
    category: 'runtime',
    description: 'Valid item location options',
    required: false,
  },
  {
    name: 'defaultItemLocation',
    type: 'text',
    category: 'runtime',
    description: 'Default item location',
    required: false,
  },

  {
    name: 'hasStoryBeats',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether the story has any story beats yet',
    required: false,
  },
  // === Memory Service ===
  {
    name: 'chapterContent',
    type: 'text',
    category: 'runtime',
    description: 'Chapter entries to summarize',
    required: false,
  },
  {
    name: 'previousContext',
    type: 'text',
    category: 'runtime',
    description: 'Previous chapter summaries for context',
    required: false,
  },
  {
    name: 'detailInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Summary length/detail instruction (from Memory Settings: Concise/Auto/Precise)',
    required: false,
  },
  {
    name: 'messagesInRange',
    type: 'text',
    category: 'runtime',
    description: 'Messages in range for chapter analysis',
    required: false,
  },
  {
    name: 'firstValidId',
    type: 'text',
    category: 'runtime',
    description: 'First valid entry ID in range',
    required: false,
  },
  {
    name: 'lastValidId',
    type: 'text',
    category: 'runtime',
    description: 'Last valid entry ID in range',
    required: false,
  },
  {
    name: 'recentContext',
    type: 'text',
    category: 'runtime',
    description: 'Recent narrative context for retrieval',
    required: false,
  },
  {
    name: 'maxChaptersPerRetrieval',
    type: 'text',
    category: 'runtime',
    description: 'Maximum chapters per retrieval decision',
    required: false,
  },

  // === Suggestions Service ===
  {
    name: 'activeThreads',
    type: 'text',
    category: 'runtime',
    description: 'Active plot threads for suggestions',
    required: false,
  },

  // === Action Choices Service ===
  {
    name: 'npcsPresent',
    type: 'text',
    category: 'runtime',
    description: 'NPCs present in the current scene',
    required: false,
  },
  {
    name: 'inventory',
    type: 'text',
    category: 'runtime',
    description: 'Current inventory contents',
    required: false,
  },
  {
    name: 'activeQuests',
    type: 'text',
    category: 'runtime',
    description: 'Active quests and objectives',
    required: false,
  },
  {
    name: 'lorebookContext',
    type: 'text',
    category: 'runtime',
    description: 'Injected lorebook entries',
    required: false,
  },
  {
    name: 'protagonistDescription',
    type: 'text',
    category: 'runtime',
    description: 'Description of the protagonist',
    required: false,
  },
  {
    name: 'povInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Point of view instruction text',
    required: false,
  },

  {
    name: 'styleGuidance',
    type: 'text',
    category: 'runtime',
    description: "A hint to match the player's terse or detailed action style",
    required: false,
  },
  // === Shared / Common ===
  {
    name: 'userInput',
    type: 'text',
    category: 'runtime',
    description: 'User input or action text',
    required: false,
  },

  // === Style Reviewer Service ===
  {
    name: 'passageCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of passages being reviewed',
    required: false,
  },
  {
    name: 'passages',
    type: 'text',
    category: 'runtime',
    description: 'Formatted passages for style review',
    required: false,
  },

  // === Lore Management Service ===
  {
    name: 'entrySummary',
    type: 'text',
    category: 'runtime',
    description: 'Summary of lorebook entries',
    required: false,
  },
  {
    name: 'recentStorySection',
    type: 'text',
    category: 'runtime',
    description: 'Recent story content for lore analysis',
    required: false,
  },
  {
    name: 'chapterSummary',
    type: 'text',
    category: 'runtime',
    description: 'Chapter summary for lore context',
    required: false,
  },

  {
    name: 'duplicateSummary',
    type: 'text',
    category: 'runtime',
    description: 'Groups of entries that may be duplicates',
    required: false,
  },
  {
    name: 'newChapterSection',
    type: 'text',
    category: 'runtime',
    description: 'The chapter just closed, when lore management runs for one',
    required: false,
  },
  {
    name: 'hasChapters',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether the story has earlier chapters',
    required: false,
  },
  {
    name: 'hasNewChapter',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether a chapter was just closed',
    required: false,
  },
  {
    name: 'hasRecentStory',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether there is story since the last chapter',
    required: false,
  },
  {
    name: 'recentStoryContinues',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether the story since the last chapter was cut short',
    required: false,
  },
  {
    name: 'hasStoryMaterial',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether there are chapters or recent story to read',
    required: false,
  },
  {
    name: 'requireDuplicateResolution',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether possible duplicates must be resolved',
    required: false,
  },
  // === Agentic Retrieval Service ===
  {
    name: 'chaptersCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of available chapters',
    required: false,
  },
  {
    name: 'chapterList',
    type: 'text',
    category: 'runtime',
    description: 'Formatted chapter list for retrieval',
    required: false,
  },
  {
    name: 'entriesCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of available lorebook entries',
    required: false,
  },
  {
    name: 'entryList',
    type: 'text',
    category: 'runtime',
    description: 'Formatted lorebook entry list',
    required: false,
  },

  {
    name: 'currentStoryTime',
    type: 'text',
    category: 'runtime',
    description: 'The current story time; empty when the story has no clock',
    required: false,
  },
  {
    name: 'grepEnabled',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether the chapter text search tool is available',
    required: false,
  },
  {
    name: 'worldStateEnabled',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether there is world state to inspect',
    required: false,
  },
  // === Entry Retrieval Service (Tier 3) ===
  {
    name: 'entrySummaries',
    type: 'text',
    category: 'runtime',
    description: 'Formatted entry summaries for LLM selection',
    required: false,
  },

  // === Timeline Fill Service ===
  {
    name: 'chapterHistory',
    type: 'text',
    category: 'runtime',
    description: 'Chapter history for timeline fill',
    required: false,
  },
  {
    name: 'timeline',
    type: 'text',
    category: 'runtime',
    description: 'Timeline data for gap filling',
    required: false,
  },
  {
    name: 'query',
    type: 'text',
    category: 'runtime',
    description: 'Query for timeline fill answer',
    required: false,
  },

  {
    name: 'alreadyInContext',
    type: 'text',
    category: 'runtime',
    description: 'What the narrator already has in context, so retrieval can skip it',
    required: false,
  },
  {
    name: 'questionsList',
    type: 'text',
    category: 'runtime',
    description: 'The numbered questions to answer from the chapters',
    required: false,
  },
  // === Translation Service ===
  {
    name: 'targetLanguage',
    type: 'text',
    category: 'runtime',
    description: 'Target language for translation',
    required: false,
  },
  {
    name: 'sourceLanguage',
    type: 'text',
    category: 'runtime',
    description: 'Source language for translation',
    required: false,
  },
  {
    name: 'content',
    type: 'text',
    category: 'runtime',
    description: 'Content to translate or process',
    required: false,
  },
  {
    name: 'elementsJson',
    type: 'text',
    category: 'runtime',
    description: 'JSON of UI elements for translation',
    required: false,
  },
  {
    name: 'suggestionsJson',
    type: 'text',
    category: 'runtime',
    description: 'JSON of suggestions for translation',
    required: false,
  },
  {
    name: 'choicesJson',
    type: 'text',
    category: 'runtime',
    description: 'JSON of action choices for translation',
    required: false,
  },

  // === Image Services ===
  {
    name: 'imageStylePrompt',
    type: 'text',
    category: 'runtime',
    description: 'Style prompt for image generation',
    required: false,
  },
  {
    name: 'characterDescriptors',
    type: 'text',
    category: 'runtime',
    description: 'Character visual descriptors for images',
    required: false,
  },
  {
    name: 'charactersWithPortraits',
    type: 'text',
    category: 'runtime',
    description: 'Characters that have portrait images',
    required: false,
  },
  {
    name: 'charactersWithoutPortraits',
    type: 'text',
    category: 'runtime',
    description: 'Characters without portrait images',
    required: false,
  },
  {
    name: 'maxImages',
    type: 'text',
    category: 'runtime',
    description: 'Maximum number of images to generate',
    required: false,
  },
  {
    name: 'chatHistory',
    type: 'text',
    category: 'runtime',
    description: 'Chat history for image context',
    required: false,
  },
  {
    name: 'translatedNarrativeBlock',
    type: 'text',
    category: 'runtime',
    description: 'Translated narrative for image analysis',
    required: false,
  },
  {
    name: 'previousResponse',
    type: 'text',
    category: 'runtime',
    description: 'Previous narrative response for background images',
    required: false,
  },
  {
    name: 'currentResponse',
    type: 'text',
    category: 'runtime',
    description: 'Current narrative response for background images',
    required: false,
  },
  {
    name: 'visualDescriptors',
    type: 'text',
    category: 'runtime',
    description: 'Visual descriptors for portrait generation',
    required: false,
  },

  // === Wizard Service ===
  {
    name: 'genreLabel',
    type: 'text',
    category: 'runtime',
    description: 'Genre label for wizard generation',
    required: false,
  },
  {
    name: 'seed',
    type: 'text',
    category: 'runtime',
    description: 'Seed text for setting expansion',
    required: false,
  },
  {
    name: 'customInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Custom user instructions for generation',
    required: false,
  },
  {
    name: 'currentSetting',
    type: 'text',
    category: 'runtime',
    description: 'Current setting data for refinement',
    required: false,
  },
  {
    name: 'toneInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Tone instruction for wizard generation',
    required: false,
  },
  {
    name: 'settingInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Setting instruction for wizard generation',
    required: false,
  },
  {
    name: 'characterName',
    type: 'text',
    category: 'runtime',
    description: 'Character name for wizard generation',
    required: false,
  },
  {
    name: 'characterDescription',
    type: 'text',
    category: 'runtime',
    description: 'Character description for wizard',
    required: false,
  },
  {
    name: 'characterBackground',
    type: 'text',
    category: 'runtime',
    description: 'Character background for wizard',
    required: false,
  },
  {
    name: 'settingContext',
    type: 'text',
    category: 'runtime',
    description: 'Setting context for character wizard',
    required: false,
  },
  {
    name: 'currentCharacter',
    type: 'text',
    category: 'runtime',
    description: 'Current character data for refinement',
    required: false,
  },
  {
    name: 'settingName',
    type: 'text',
    category: 'runtime',
    description: 'Setting name for wizard generation',
    required: false,
  },
  {
    name: 'count',
    type: 'text',
    category: 'runtime',
    description: 'Count of supporting characters to generate',
    required: false,
  },
  {
    name: 'outputFormat',
    type: 'text',
    category: 'runtime',
    description: 'Output format instruction for wizard',
    required: false,
  },
  {
    name: 'title',
    type: 'text',
    category: 'runtime',
    description: 'Story title for opening generation',
    required: false,
  },
  {
    name: 'storyStartingTime',
    type: 'text',
    category: 'runtime',
    description: 'When the opening scene ends and the story begins, or a request to suggest one',
    required: false,
  },
  {
    name: 'atmosphereSection',
    type: 'text',
    category: 'runtime',
    description: 'Atmosphere section for opening generation',
    required: false,
  },
  {
    name: 'supportingCharactersSection',
    type: 'text',
    category: 'runtime',
    description: 'Supporting characters section for opening',
    required: false,
  },
  {
    name: 'tenseInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Tense instruction for wizard',
    required: false,
  },
  {
    name: 'povPerspective',
    type: 'text',
    category: 'runtime',
    description: 'POV perspective description',
    required: false,
  },
  {
    name: 'povPerspectiveInstructions',
    type: 'text',
    category: 'runtime',
    description: 'POV perspective instructions',
    required: false,
  },
  {
    name: 'currentOpening',
    type: 'text',
    category: 'runtime',
    description: 'Current opening text for refinement',
    required: false,
  },
  {
    name: 'openingInstruction',
    type: 'text',
    category: 'runtime',
    description: 'Opening generation instruction',
    required: false,
  },
  {
    name: 'guidanceSection',
    type: 'text',
    category: 'runtime',
    description: 'Guidance section for opening refinement',
    required: false,
  },
  {
    name: 'cardContent',
    type: 'text',
    category: 'runtime',
    description: 'Character card content for import',
    required: false,
  },
  {
    name: 'lorebookName',
    type: 'text',
    category: 'runtime',
    description: 'Lorebook name for vault import',
    required: false,
  },
  {
    name: 'entriesJson',
    type: 'text',
    category: 'runtime',
    description: 'Lorebook entries JSON for vault import',
    required: false,
  },
  {
    name: 'entryCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of lorebook entries in vault import',
    required: false,
  },

  // === Interactive Vault ===
  {
    name: 'characterCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of characters in the vault',
    required: false,
  },
  {
    name: 'lorebookCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of lorebooks in the vault',
    required: false,
  },
  {
    name: 'totalEntryCount',
    type: 'text',
    category: 'runtime',
    description: 'Total number of lorebook entries in the vault',
    required: false,
  },
  {
    name: 'scenarioCount',
    type: 'text',
    category: 'runtime',
    description: 'Number of scenarios in the vault',
    required: false,
  },
  {
    name: 'userMessage',
    type: 'text',
    category: 'runtime',
    description: "The user's message in the Vault assistant",
    required: false,
  },
  {
    name: 'focusedEntityType',
    type: 'text',
    category: 'runtime',
    description: 'character, lorebook or scenario when opened from that editor; empty otherwise',
    required: false,
  },
  {
    name: 'focusedEntityId',
    type: 'text',
    category: 'runtime',
    description: 'ID of the entity the assistant was opened from',
    required: false,
  },
  {
    name: 'focusedEntityName',
    type: 'text',
    category: 'runtime',
    description: 'Name of the entity the assistant was opened from',
    required: false,
  },
  {
    name: 'focusedEntityRecord',
    type: 'text',
    category: 'runtime',
    description:
      "JSON of the focused entity's current state, set only on a turn where it changed since the last one sent",
    required: false,
  },
  {
    name: 'focusedEntityRemoved',
    type: 'boolean',
    category: 'runtime',
    description: 'Whether the focused entity is gone from the vault as of this turn',
    required: false,
  },

  // === Runtime Variable Context ===
  {
    name: 'runtimeVars_characters',
    type: 'text',
    category: 'runtime',
    description: 'Runtime variable values for all characters (formatted text block)',
    required: false,
  },
  {
    name: 'runtimeVars_locations',
    type: 'text',
    category: 'runtime',
    description: 'Runtime variable values for all locations (formatted text block)',
    required: false,
  },
  {
    name: 'runtimeVars_items',
    type: 'text',
    category: 'runtime',
    description: 'Runtime variable values for all items (formatted text block)',
    required: false,
  },
  {
    name: 'runtimeVars_storyBeats',
    type: 'text',
    category: 'runtime',
    description: 'Runtime variable values for all story beats (formatted text block)',
    required: false,
  },
  {
    name: 'runtimeVars_protagonist',
    type: 'text',
    category: 'runtime',
    description: 'Runtime variable values for the protagonist only',
    required: false,
  },
  {
    name: 'customVariableInstructions',
    type: 'text',
    category: 'runtime',
    description:
      'Custom variable extraction instructions for the classifier (auto-generated from runtime variable definitions)',
    required: false,
  },
]

/**
 * Singleton variable registry instance
 * Pre-loaded with system and runtime variables. Use this throughout the application.
 */
export const variableRegistry = new VariableRegistry()

// Register runtime variables at module load time
variableRegistry.registerMany(RUNTIME_VARIABLES)
