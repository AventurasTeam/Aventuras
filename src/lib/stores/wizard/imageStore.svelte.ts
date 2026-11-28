import { settings } from '#lib/stores/settings.svelte.ts'
import { normalizeImageDataUrl } from '#lib/utils/image.ts'
import {
  missingCredential,
  portraitCredentialError,
  getProviderDisplayName,
  generatePortrait as sdkGeneratePortrait,
  resolveStylePromptForPack,
} from '#lib/services/ai/image/index.ts'
import { ContextBuilder } from '#lib/services/context/index.ts'
import { createLogger } from '#lib/log.ts'
import type { GeneratedCharacter, GeneratedProtagonist } from '#lib/services/ai/sdk/index.ts'

const log = createLogger('WizardPortrait')

/**
 * Build a portrait generation prompt using ContextBuilder pipeline.
 */
async function buildPortraitPrompt(
  packId: string | undefined,
  stylePrompt: string,
  visualDescriptors: string,
  characterName: string,
): Promise<string> {
  const ctx = await ContextBuilder.forPackId(packId)
  ctx.add({
    mode: 'adventure',
    pov: 'second',
    tense: 'present',
    protagonistName: '',
    imageStylePrompt: stylePrompt,
    visualDescriptors,
    characterName,
  })
  const { system } = await ctx.render('image-portrait-generation')
  return system
}

export class ImageStore {
  /** The pack the wizard has selected; read live, since the user can change it mid-wizard. */
  private packId: () => string | undefined

  constructor(packId: () => string | undefined) {
    this.packId = packId
  }

  protagonistVisualDescriptors = $state('')
  protagonistPortrait = $state<string | null>(null)
  isGeneratingProtagonistPortrait = $state(false)
  isUploadingProtagonistPortrait = $state(false)
  portraitError = $state<string | null>(null)

  supportingCharacterVisualDescriptors = $state<Record<string, string>>({})
  supportingCharacterPortraits = $state<Record<string, string | null>>({})
  generatingPortraitName = $state<string | null>(null)
  uploadingCharacterName = $state<string | null>(null)

  // Actions
  /** Appearance and portrait are keyed by name, so a renamed character takes them along. */
  renameSupportingCharacter(from: string, to: string) {
    const { [from]: descriptors = '', ...otherDescriptors } =
      this.supportingCharacterVisualDescriptors
    const { [from]: portrait = null, ...otherPortraits } = this.supportingCharacterPortraits
    this.supportingCharacterVisualDescriptors = { ...otherDescriptors, [to]: descriptors }
    this.supportingCharacterPortraits = { ...otherPortraits, [to]: portrait }
  }

  async generateProtagonistPortrait(protagonist: GeneratedProtagonist | null) {
    if (!protagonist || this.isGeneratingProtagonistPortrait) return

    const imageSettings = settings.systemServicesSettings.imageGeneration

    log('Starting protagonist portrait generation', {
      protagonistName: protagonist.name,
      model: settings.getImageProfile(imageSettings.portraitProfileId ?? '')?.model ?? '',
      styleId: imageSettings.portraitStyleId,
    })

    const missing = missingCredential()
    if (missing) {
      const providerName = getProviderDisplayName()
      log('Missing credentials for provider', { provider: providerName, missing })
      this.portraitError = portraitCredentialError(providerName, missing)
      return
    }

    const descriptors = this.protagonistVisualDescriptors.trim()
    if (!descriptors) {
      log('No visual descriptors provided')
      this.portraitError = 'Add appearance descriptors first'
      return
    }

    this.isGeneratingProtagonistPortrait = true
    this.portraitError = null

    try {
      const packId = this.packId()
      const stylePrompt = await resolveStylePromptForPack(packId, imageSettings.portraitStyleId)
      const portraitPrompt = await buildPortraitPrompt(
        packId,
        stylePrompt,
        descriptors,
        protagonist.name,
      )

      log('Sending protagonist portrait request', {
        promptLength: portraitPrompt.length,
      })

      const base64 = await sdkGeneratePortrait(portraitPrompt)

      log('Protagonist portrait generated successfully', {
        protagonistName: protagonist.name,
      })

      this.protagonistPortrait = normalizeImageDataUrl(base64)
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to generate portrait'
      log('Protagonist portrait generation failed', {
        protagonistName: protagonist.name,
        error: errorMessage,
      })
      this.portraitError = errorMessage
    } finally {
      this.isGeneratingProtagonistPortrait = false
    }
  }

  async generateSupportingCharacterPortrait(
    charName: string,
    supportingCharacters: GeneratedCharacter[],
  ) {
    const char = supportingCharacters.find((c) => c.name === charName)
    if (!char || this.generatingPortraitName !== null) return

    const imageSettings = settings.systemServicesSettings.imageGeneration

    log('Starting supporting character portrait generation', {
      characterName: charName,
      model: settings.getImageProfile(imageSettings.portraitProfileId ?? '')?.model ?? '',
      styleId: imageSettings.portraitStyleId,
    })

    const missing = missingCredential()
    if (missing) {
      const providerName = getProviderDisplayName()
      log('Missing credentials for provider', { provider: providerName, missing })
      this.portraitError = portraitCredentialError(providerName, missing)
      return
    }

    const descriptors = (this.supportingCharacterVisualDescriptors[charName] || '').trim()
    if (!descriptors) {
      log('No visual descriptors provided for character', { characterName: charName })
      this.portraitError = `Add appearance descriptors for ${char.name} first`
      return
    }

    this.generatingPortraitName = charName
    this.portraitError = null

    try {
      const packId = this.packId()
      const stylePrompt = await resolveStylePromptForPack(packId, imageSettings.portraitStyleId)
      const portraitPrompt = await buildPortraitPrompt(packId, stylePrompt, descriptors, char.name)

      log('Sending supporting character portrait request', {
        characterName: charName,
        promptLength: portraitPrompt.length,
      })

      const base64 = await sdkGeneratePortrait(portraitPrompt)

      log('Supporting character portrait generated successfully', {
        characterName: charName,
      })

      this.supportingCharacterPortraits[charName] = normalizeImageDataUrl(base64)!
      // Force update for reactive map
      this.supportingCharacterPortraits = { ...this.supportingCharacterPortraits }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to generate portrait'
      log('Supporting character portrait generation failed', {
        characterName: charName,
        error: errorMessage,
      })
      this.portraitError = errorMessage
    } finally {
      this.generatingPortraitName = null
    }
  }

  removeProtagonistPortrait() {
    this.protagonistPortrait = null
    this.portraitError = null
  }

  removeSupportingCharacterPortrait(charName: string) {
    this.supportingCharacterPortraits[charName] = null
    this.supportingCharacterPortraits = { ...this.supportingCharacterPortraits }
    this.portraitError = null
  }

  async handleProtagonistPortraitUpload(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return

    this.isUploadingProtagonistPortrait = true
    this.portraitError = null

    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('Please select an image file')
      }

      if (file.size > 5 * 1024 * 1024) {
        throw new Error('Image must be smaller than 5MB')
      }

      const reader = new FileReader()
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => {
          const result = reader.result
          if (typeof result !== 'string' || !result.startsWith('data:image/')) {
            reject(new Error('Failed to read image data'))
            return
          }
          resolve(result)
        }
        reader.onerror = () => reject(new Error('Failed to read file'))
        reader.readAsDataURL(file)
      })

      this.protagonistPortrait = dataUrl
    } catch (error) {
      this.portraitError = error instanceof Error ? error.message : 'Failed to upload portrait'
    } finally {
      this.isUploadingProtagonistPortrait = false
      input.value = ''
    }
  }

  async handleSupportingCharacterPortraitUpload(event: Event, charName: string) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return

    this.uploadingCharacterName = charName
    this.portraitError = null

    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('Please select an image file')
      }

      if (file.size > 5 * 1024 * 1024) {
        throw new Error('Image must be smaller than 5MB')
      }

      const reader = new FileReader()
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => {
          const result = reader.result
          if (typeof result !== 'string' || !result.startsWith('data:image/')) {
            reject(new Error('Failed to read image data'))
            return
          }
          resolve(result)
        }
        reader.onerror = () => reject(new Error('Failed to read file'))
        reader.readAsDataURL(file)
      })

      this.supportingCharacterPortraits[charName] = dataUrl
      this.supportingCharacterPortraits = { ...this.supportingCharacterPortraits }
    } catch (error) {
      this.portraitError = error instanceof Error ? error.message : 'Failed to upload portrait'
    } finally {
      this.uploadingCharacterName = null
      input.value = ''
    }
  }
}
