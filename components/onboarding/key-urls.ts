import type { OnboardingProviderType } from '@/lib/actions'

/** Where a user of each native wizard type gets an API key; opened in the default browser. */
export const ONBOARDING_KEY_URLS: Readonly<
  Record<Exclude<OnboardingProviderType, 'openai-compatible'>, string>
> = {
  openrouter: 'https://openrouter.ai/keys',
  nanogpt: 'https://nano-gpt.com/api',
  'nvidia-nim': 'https://build.nvidia.com/settings/api-keys',
}
