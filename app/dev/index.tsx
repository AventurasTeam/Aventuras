import { Link } from 'expo-router'
import { Platform, ScrollView } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

const ROUTES = [
  { href: '/dev/db-check', label: 'DB check (M1.2 smoke)' },
  { href: '/dev/reseed', label: 'Reseed database (wipe + seed dataset)' },
  { href: '/dev/fork-cost', label: 'Fork cost (M6.3)' },
  { href: '/dev/hash-cost', label: 'Hash cost (model verify)', nativeOnly: true },
  { href: '/dev/probe-captures', label: 'Probe captures (M3.5 smoke)' },
  { href: '/dev/foundations', label: 'Foundations explorer' },
  { href: '/dev/button', label: 'Button' },
  { href: '/dev/text', label: 'Text' },
  { href: '/dev/heading', label: 'Heading' },
  { href: '/dev/popover', label: 'Popover' },
  { href: '/dev/sheet', label: 'Sheet' },
  { href: '/dev/select', label: 'Select' },
  { href: '/dev/multi-select', label: 'MultiSelect' },
  { href: '/dev/input', label: 'Input + Textarea' },
  { href: '/dev/choice', label: 'Switch + Checkbox' },
  { href: '/dev/visual', label: 'Icon + Avatar' },
  { href: '/dev/icon-action', label: 'IconAction' },
  { href: '/dev/empty-state', label: 'EmptyState' },
  { href: '/dev/autocomplete', label: 'Autocomplete' },
  { href: '/dev/form-row', label: 'FormRow' },
  { href: '/dev/entity-kind-icon', label: 'EntityKindIcon' },
  { href: '/dev/list-row', label: 'ListRow' },
  { href: '/dev/save-bar', label: 'SaveBar' },
  { href: '/dev/json-viewer', label: 'JSONViewer' },
  { href: '/dev/importer-menu', label: 'ImporterMenu' },
  { href: '/dev/calendar-picker', label: 'CalendarPicker' },
  { href: '/dev/color-picker', label: 'ColorPicker' },
  { href: '/dev/searchable-overlay-list', label: 'SearchableOverlayList' },
  { href: '/dev/provider-model-picker', label: 'ProviderModelPicker' },
  { href: '/dev/actions-menu', label: 'ActionsMenu' },
  { href: '/dev/suggestion-categories-editor', label: 'SuggestionCategoriesEditor' },
  { href: '/dev/tag-input', label: 'TagInput' },
  { href: '/dev/toolbar', label: 'Toolbar' },
  { href: '/dev/delta-log-row', label: 'DeltaLogRow' },
  { href: '/dev/story-card', label: 'StoryCard' },
  { href: '/dev/entry-card', label: 'EntryCard' },
  { href: '/dev/loading', label: 'Spinner + Skeleton' },
  { href: '/dev/tabs', label: 'Tabs' },
  { href: '/dev/chip-tag', label: 'Chip + Tag' },
  { href: '/dev/accordion', label: 'Accordion' },
  { href: '/dev/alert-dialog', label: 'AlertDialog' },
  { href: '/dev/dialog', label: 'Dialog' },
  { href: '/dev/toast', label: 'Toast' },
] as const

export default function DevIndex() {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="flex-1 bg-bg-base"
      contentContainerClassName="gap-2 p-4"
    >
      <Text size="lg">Dev surfaces</Text>
      {ROUTES.filter((r) => Platform.OS !== 'web' || !('nativeOnly' in r)).map((r) => (
        <Link key={r.href} href={r.href} asChild>
          <Button variant="secondary">
            <Text>{r.label}</Text>
          </Button>
        </Link>
      ))}
    </ScrollView>
  )
}
