<script lang="ts">
  import { onDestroy } from 'svelte'
  import ActionModal from '#lib/components/shared/ActionModal.svelte'
  import ColorPicker from '#lib/components/shared/ColorPicker.svelte'
  import { Label } from '#lib/components/ui/label/index.ts'
  import { settings } from '#lib/stores/settings.svelte.ts'
  import { ui } from '#lib/stores/ui.svelte.ts'
  import { errMessage } from '#lib/utils/error.ts'
  import { CUSTOM_COLORS, cssColorToHex } from '../../../themes/customTheme'

  interface Props {
    onClosed: () => void
  }

  let { onClosed }: Props = $props()

  let open = $state(true)
  let saving = $state(false)
  const original = settings.uiSettings.customThemeCss
  let saved = false

  /** The colours as the app resolves them, so unset ones show the theme's own. */
  const colors = $derived.by(() => {
    void settings.uiSettings.customThemeCss
    const style = getComputedStyle(document.documentElement)
    return new Map(
      CUSTOM_COLORS.map(({ name }) => [
        name,
        cssColorToHex(style.getPropertyValue(name).trim()) ?? '#888888',
      ]),
    )
  })

  async function save() {
    saving = true
    try {
      await settings.saveCustomThemeCss(settings.uiSettings.customThemeCss)
      saved = true
      open = false
    } catch (err) {
      ui.showToast(`Saving the colours failed: ${errMessage(err)}`, 'error')
    } finally {
      saving = false
    }
  }

  function cancel() {
    settings.previewCustomThemeCss(original)
    open = false
  }

  // Every dismissal goes through cancel(); this covers the modal being unmounted unsaved.
  onDestroy(() => {
    if (!saved && settings.uiSettings.customThemeCss !== original) {
      settings.previewCustomThemeCss(original)
    }
  })
</script>

<ActionModal
  bind:open
  {onClosed}
  onCancel={cancel}
  title="Edit the Custom theme's colours"
  description="Changes show as you pick. Anything else is edited in an exported CSS file."
  action={{ label: 'Save', onConfirm: () => void save() }}
  busy={saving}
  dirty={settings.uiSettings.customThemeCss !== original}
  requireChange
  discardQuestion={{
    title: 'Discard your colour changes?',
    description: 'The colours go back to how they were.',
  }}
  size="lg"
>
  <!-- Inert while saving, so the colours shown stay the ones being saved. -->
  <div class="flex flex-col gap-2" inert={saving}>
    {#each CUSTOM_COLORS as color (color.name)}
      <div class="flex items-center justify-between gap-3">
        <Label class="text-sm">{color.label}</Label>
        <ColorPicker
          label={color.label}
          value={colors.get(color.name) ?? '#888888'}
          onChange={(c) => {
            if (!saving) settings.setCustomColor(color.name, c)
          }}
        />
      </div>
    {/each}
  </div>
</ActionModal>
