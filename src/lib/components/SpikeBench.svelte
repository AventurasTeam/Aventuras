<!-- SPIKE(search-index): on-device timing for the search-index spike. Throwaway. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { invoke } from '@tauri-apps/api/core'
  import { listen, type UnlistenFn } from '@tauri-apps/api/event'
  import { writeTextFile } from '@tauri-apps/plugin-fs'
  import { database } from '#lib/services/database.ts'
  import { resolveSaveTarget } from '#lib/services/exportTarget.ts'
  import { errMessage } from '#lib/utils/error.ts'

  type Scale = 'quick' | 'full' | 'retrieval' | 'library'

  let open = $state(false)
  let running = $state(false)
  let lines = $state<string[]>([])
  let lastScale = $state<Scale>('quick')
  let unlisten: UnlistenFn | undefined

  onDestroy(() => unlisten?.())

  async function run(scale: Scale) {
    running = true
    lastScale = scale
    lines = []
    try {
      unlisten ??= await listen<string>('spike://progress', (e) => {
        lines.push(e.payload)
      })
      let header: string[]
      try {
        header = await database.spikeProbe()
      } catch (e) {
        header = [`probe failed: ${errMessage(e)}`]
      }
      await invoke('spike_bench', { scale, header })
    } catch (e) {
      lines.push(`bench failed: ${errMessage(e)}`)
    } finally {
      running = false
    }
  }

  async function saveResults() {
    try {
      const text = await invoke<string>('spike_results', { scale: lastScale })
      const target = await resolveSaveTarget(`spike-results-${lastScale}.txt`, [
        { name: 'Text', extensions: ['txt'] },
      ])
      if (!target) return
      await writeTextFile(target.destPath, text)
      lines.push(`saved to ${target.destPath}`)
    } catch (e) {
      lines.push(`save failed: ${errMessage(e)}`)
    }
  }
</script>

{#if open}
  <div
    class="bg-background text-foreground fixed inset-x-2 top-10 bottom-16 z-[1000] flex flex-col gap-2 rounded border p-2 shadow-lg"
  >
    <div class="flex flex-wrap gap-2">
      <button class="rounded border px-3 py-1" disabled={running} onclick={() => run('quick')}>
        Quick
      </button>
      <button class="rounded border px-3 py-1" disabled={running} onclick={() => run('full')}>
        Full
      </button>
      <button class="rounded border px-3 py-1" disabled={running} onclick={() => run('retrieval')}>
        Retrieval
      </button>
      <button class="rounded border px-3 py-1" disabled={running} onclick={() => run('library')}>
        Library
      </button>
      <button class="rounded border px-3 py-1" onclick={saveResults}>Save results</button>
      <button class="ml-auto rounded border px-3 py-1" onclick={() => (open = false)}>Close</button>
    </div>
    <p class="text-muted-foreground text-xs">
      {running
        ? 'Running. Keep the screen on and the app in front.'
        : `Quick takes about a minute; Full, Retrieval and Library can take 15+. Library needs about 1 GB free. Save results saves ${lastScale}.`}
    </p>
    <pre
      class="flex-1 overflow-auto font-mono text-[10px] leading-tight whitespace-pre-wrap">{lines.join(
        '\n',
      )}</pre>
  </div>
{/if}

<button
  class="bg-primary text-primary-foreground fixed bottom-2 left-2 z-[1000] rounded px-2 py-1 text-xs opacity-70"
  onclick={() => (open = !open)}
>
  Bench
</button>
