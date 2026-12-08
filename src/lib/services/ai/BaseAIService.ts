import * as z from 'zod'
import { settings, type ServiceId } from '#lib/stores/settings.svelte.ts'
import { generateStructured } from './sdk/generate'

export abstract class BaseAIService {
  protected readonly serviceId: ServiceId

  constructor(serviceId: ServiceId) {
    this.serviceId = serviceId
  }

  protected get presetId(): string {
    return settings.getServicePresetId(this.serviceId)
  }

  protected async generate<T>(
    schema: z.ZodType<T>,
    system: string,
    prompt: string,
    templateId: string,
    activityParentId?: string,
    signal?: AbortSignal,
    { rejectCutOff = false }: { rejectCutOff?: boolean } = {},
  ): Promise<T> {
    return generateStructured(
      {
        presetId: this.presetId,
        schema,
        system,
        prompt,
        activityParentId,
        signal,
        rejectCutOff,
      },
      templateId,
    )
  }
}
