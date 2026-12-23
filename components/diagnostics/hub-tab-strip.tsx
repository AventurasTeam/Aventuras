import { type ReactElement } from 'react'
import { View } from 'react-native'

import { Select } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'

import { activeTabOf, type HubTabEntry } from './tabs'

function TabLabel({ entry }: { entry: HubTabEntry }) {
  const { Badge } = entry
  return (
    <>
      <Text>{entry.label()}</Text>
      <Badge />
    </>
  )
}

function TabRow({ entry, selected }: { entry: HubTabEntry; selected: boolean }) {
  const { Badge } = entry
  return (
    <View className="flex-1 flex-row items-center justify-between gap-3">
      <Text size="sm" className={selected ? 'font-semibold' : undefined}>
        {entry.label()}
      </Text>
      <Badge />
    </View>
  )
}

/**
 * The hub's tabs: a strip on desktop; a dropdown Select on tablet and phone, where five labels
 * with badges overflow (tabs.md → Tab-strip overflow rule).
 */
export function HubTabStrip({ entries }: { entries: readonly HubTabEntry[] }): ReactElement {
  const tier = useTier()
  const active = diagnosticsHubStore.useHub(activeTabOf)
  const badgeLabels = diagnosticsHubStore.useHub((state) => state.badgeLabels)

  const open = (value: string) => {
    const entry = entries.find((candidate) => candidate.id === value)
    if (entry !== undefined) diagnosticsHubStore.openTab(entry.id)
  }

  if (tier === 'desktop') {
    return (
      <Tabs value={active} onValueChange={open}>
        <TabsList>
          {entries.map((entry) => (
            <TabsTrigger key={entry.id} value={entry.id}>
              <TabLabel entry={entry} />
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    )
  }

  return (
    <Select
      mode="dropdown"
      size="sm"
      label={t('diagnostics:tabSelect.label')}
      value={active}
      onValueChange={open}
      // A native option speaks its label and then its description; the badge's text rides there.
      options={entries.map((entry) => ({
        value: entry.id,
        label: entry.label(),
        description: badgeLabels[entry.id],
      }))}
      renderRow={({ option, selected }) => {
        const entry = entries.find((candidate) => candidate.id === option.value)
        return entry !== undefined ? <TabRow entry={entry} selected={selected} /> : null
      }}
    />
  )
}
