import type { ReactNode } from 'react'
import { Controller, useForm, useWatch, type Control } from 'react-hook-form'
import { ScrollView, View } from 'react-native'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import type { ExecutionProviderName, HfGraphOption } from '@/lib/embedder'
import { byteSizeLabel, t } from '@/lib/i18n'

import type { InstallOptions } from './embedder-download-dialog-machine'
import { ExecutionProviderSelect } from './execution-provider-select'

export type InstallOptionsFormValues = InstallOptions & {
  modelId: string
  /** The picked graph's repo path; a form offering no graph (an import's) leaves it empty. */
  graphRepoPath: string
}

export type InstallOptionsFormProps = {
  defaultValues: InstallOptionsFormValues
  graphs?: readonly HfGraphOption[]
  executionProviders: readonly ExecutionProviderName[]
  submitLabel: string
  /** testID of the submit button. Default `embedder-options-submit`. */
  submitTestID?: string
  /** What the step says above its fields; it scrolls with them, above the actions. */
  intro?: ReactNode
  /** Extra validity the host requires, such as an import's id rule, collision check and complete set. */
  canSubmit?: (values: InstallOptionsFormValues) => boolean
  /** The first field, above the options (an import's `Model id`). Receives the form's control. */
  modelIdField?: (control: Control<InstallOptionsFormValues>) => ReactNode
  onSubmit: (values: InstallOptionsFormValues) => void
  onCancel: () => void
}

const NO_GRAPHS: readonly HfGraphOption[] = []

function graphLabel(graph: HfGraphOption): string {
  return t('embedder:options.graphOption', {
    path: graph.repoPath,
    size: byteSizeLabel(graph.sizeBytes),
  })
}

export function InstallOptionsForm({
  defaultValues,
  graphs = NO_GRAPHS,
  executionProviders,
  submitLabel,
  submitTestID = 'embedder-options-submit',
  canSubmit,
  modelIdField,
  intro,
  onSubmit,
  onCancel,
}: InstallOptionsFormProps) {
  const { control, handleSubmit } = useForm<InstallOptionsFormValues>({ defaultValues })
  const modelId = useWatch({ control, name: 'modelId' })
  const ep = useWatch({ control, name: 'ep' })
  const documentPrefix = useWatch({ control, name: 'documentPrefix' })
  const queryPrefix = useWatch({ control, name: 'queryPrefix' })
  const graphRepoPath = useWatch({ control, name: 'graphRepoPath' })
  const ready =
    canSubmit === undefined ||
    canSubmit({ modelId, ep, documentPrefix, queryPrefix, graphRepoPath })
  const graphOptions: SelectOption[] = graphs.map((graph) => ({
    value: graph.repoPath,
    label: graphLabel(graph),
  }))
  // Actions outside the scroller keep Cancel on screen in a short panel (overlays.md → Pinned
  // actions). Web clips scroller edges: the inset, margin-cancelled, clears the 3px focus ring.
  return (
    <View className="shrink gap-4">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="shrink web:-m-1"
        contentContainerClassName="gap-3 web:p-1"
      >
        {intro}
        {modelIdField?.(control)}
        {graphs.length > 1 ? (
          <Controller
            control={control}
            name="graphRepoPath"
            render={({ field }) => (
              <View className="gap-1.5">
                <Text size="sm" variant="muted">
                  {t('embedder:options.modelFile')}
                </Text>
                <Select
                  mode="dropdown"
                  label={t('embedder:options.modelFile')}
                  options={graphOptions}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              </View>
            )}
          />
        ) : null}
        {executionProviders.length > 1 ? (
          <Controller
            control={control}
            name="ep"
            render={({ field }) => (
              <ExecutionProviderSelect
                value={field.value}
                options={executionProviders}
                onChange={field.onChange}
              />
            )}
          />
        ) : null}
        <Accordion type="single" collapsible defaultValue="">
          <AccordionItem value="advanced">
            <AccordionTrigger>
              <Text>{t('embedder:options.advanced')}</Text>
            </AccordionTrigger>
            <AccordionContent className="gap-3">
              <PrefixField
                control={control}
                name="documentPrefix"
                label={t('embedder:options.documentPrefix')}
              />
              <PrefixField
                control={control}
                name="queryPrefix"
                label={t('embedder:options.queryPrefix')}
              />
              <Text size="sm" variant="muted">
                {t('embedder:options.poolingNote')}
              </Text>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </ScrollView>
      <DialogFooter>
        <Button variant="secondary" onPress={onCancel}>
          <Text>{t('embedder:action.cancel')}</Text>
        </Button>
        <Button
          variant="primary"
          testID={submitTestID}
          disabled={!ready}
          onPress={() => void handleSubmit(onSubmit)()}
        >
          <Text>{submitLabel}</Text>
        </Button>
      </DialogFooter>
    </View>
  )
}

// Verbatim: a prefix's trailing whitespace is part of what the model was trained on.
function PrefixField({
  control,
  name,
  label,
}: {
  control: Control<InstallOptionsFormValues>
  name: 'documentPrefix' | 'queryPrefix'
  label: string
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <View className="gap-1.5">
          <Text size="sm" variant="muted">
            {label}
          </Text>
          <Input
            aria-label={label}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      )}
    />
  )
}
