import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { Controller, type Control } from 'react-hook-form'
import { Linking, Platform, ScrollView, View } from 'react-native'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { TextLink } from '@/components/ui/text-link'
import { logger } from '@/lib/diagnostics'
import {
  awaitModelCleanup,
  buildDownloadPlan,
  CatalogDimMismatchError,
  downloadFailureCode,
  EmbedderDownloadError,
  HashMismatchError,
  HfStatusError,
  hfStatusCause,
  embedderPlatformKey,
  executionProvidersFor,
  findInstallCollision,
  getCatalogEntry,
  hfInstallPlan,
  importSetProblem,
  isValidModelId,
  parseHfModelInput,
  requireCatalogDim,
  runModelCleanup,
  withLocalModelHold,
  type DownloadPlanRow,
  type ExecutionProviderName,
  type HfResolveFailure,
  type ImportSetProblem,
  type InstallCollision,
  type ModelCardResult,
  type ResolvedHfModel,
} from '@/lib/embedder'
import { byteSizeLabel, t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { useTheme } from '@/lib/themes'
import { messageOf } from '@/lib/thrown'
import { cn } from '@/lib/utils'

import {
  acceptedLicense,
  hfDownloadSize,
  initialState,
  pickedGraph,
  reducer,
  type AcceptedLicense,
  type CatalogEntry,
  type DialogAction,
  type DialogDriver,
  type DialogInit,
  type DialogResolution,
  type DialogState,
  type DownloadPath,
  type FailReason,
  type FileProgress,
  type HfInstallOptions,
  type HfSeed,
  type ImportBundle,
  type ImportFailure,
  type ImportValues,
  type InstallOptions,
  type PersistInstallArgs,
  type ResolveFailCause,
  type VerifyResult,
} from './embedder-download-dialog-machine'
import { InstallOptionsForm, type InstallOptionsFormValues } from './install-options-form'
import ModelCardDocument from './model-card-document'

// Every outbound link here originates in remote model-card JSON, so the scheme
// is checked before handing it to the OS — on Android an unvalidated scheme
// reaches other installed apps through ACTION_VIEW.
function openExternalUrl(url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    logger.warn('embedder.blocked_external_url', { url })
    return
  }
  void Linking.openURL(url).catch((e: unknown) => {
    logger.error('embedder.open_external_failed', {
      url,
      error: messageOf(e),
    })
  })
}

type EmbedderDownloadDialogViewProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: DialogState
  onAcceptLicense: () => void
  onDeclineLicense: () => void
  onSubmitHfInput: (input: string) => void
  /** `ep-picker`'s confirm: the options the download and the install commit use. */
  onConfirmOptions: (options: HfInstallOptions) => void
  /** `import-confirm`'s confirm: the id and options the import stages and commits under. */
  onConfirmImport: (values: ImportValues) => void
  /** A catalog collision's `Use curated entry`. */
  onUseCurated: (catalogId: string) => void
  onCancel: () => void
  onRetry: () => void
  onClose: () => void
  /** Optional named portal host. Routes the modal into a specific
   * `<PortalHost name={...} />` rather than the app-level default —
   * needed by Storybook's ThemeMatrix so each themed wrapper hosts
   * its own modal. */
  portalHost?: string
  /** This platform's execution providers; one or none hides every EP select. */
  executionProviders: readonly ExecutionProviderName[]
  /** Ids an import must not take, checked as the `Model id` is typed. */
  findCollision: (id: string) => InstallCollision | null
}

export function EmbedderDownloadDialogView(props: EmbedderDownloadDialogViewProps) {
  const { open, onOpenChange, state, portalHost } = props
  const [hfInputValue, setHfInputValue] = useState('')
  // A keyboard leaves a phone no room to pin a title over a field, so those steps scroll theirs.
  const titleScrolls =
    state.kind === 'hf-input' || state.kind === 'ep-picker' || state.kind === 'import-confirm'
  const title = <Header state={state} />
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* 560px overrides the primitive's sm:max-w-lg (≈512px) per
          the design spec: "560px-capped centered shape." */}
      {/* No header ×: every state carries an explicit affordance, and a header
          close would bypass the machine's cancel path (partial-file cleanup). */}
      <DialogContent
        className="sm:max-w-[560px]"
        portalHost={portalHost}
        hideCloseButton
        scrollable={false}
      >
        {titleScrolls ? null : title}
        <Body
          {...props}
          scrolledTitle={titleScrolls ? title : null}
          hfInputValue={hfInputValue}
          onHfInputChange={setHfInputValue}
        />
        <Footer {...props} hfInputValue={hfInputValue} />
      </DialogContent>
    </Dialog>
  )
}

export type { EmbedderDownloadDialogViewProps }

function Header({ state }: { state: DialogState }) {
  return (
    <DialogHeader hasCloseButton={false}>
      <DialogTitle>{titleFor(state)}</DialogTitle>
    </DialogHeader>
  )
}

function titleFor(state: DialogState): string {
  switch (state.kind) {
    case 'hf-input':
      return t('embedder:title.hfInput')
    case 'resolving':
      return t('embedder:title.resolving')
    case 'card-fetch':
    case 'license':
    case 'declined':
      return t('embedder:title.install', { model: state.meta.displayName })
    case 'ep-picker':
      return t('embedder:title.epPicker', { model: state.meta.displayName })
    case 'import-confirm':
      return t('embedder:title.import')
    case 'importing':
      return t('embedder:title.importing', { model: state.values.modelId })
    case 'downloading':
      return t('embedder:title.downloading', { model: state.meta.displayName })
    case 'verifying':
      return t('embedder:title.verifying', { model: state.meta.displayName })
    case 'done':
      return t('embedder:title.installed', { model: state.meta.displayName })
    case 'failed':
      return failedTitle(state.reason)
  }
}

function failedTitle(reason: FailReason): string {
  switch (reason.kind) {
    case 'cancelled':
      return t('embedder:failedTitle.cancelled')
    case 'card-fetch-failed':
      return t('embedder:failedTitle.cardFetchFailed')
    case 'resolve-failed':
      return t('embedder:failedTitle.resolveFailed')
    case 'collision':
      return reason.collision.kind === 'catalog'
        ? t('embedder:failedTitle.collisionCatalog')
        : t('embedder:failedTitle.collisionInstalled')
    case 'download-failed':
      return t('embedder:failedTitle.downloadFailed')
    case 'validation-failed':
      return t('embedder:failedTitle.validationFailed')
    case 'hash-mismatch':
      return t('embedder:failedTitle.hashMismatch')
    case 'verify-error':
      return t('embedder:failedTitle.verifyError')
    case 'smoke-test-failed':
      return t('embedder:failedTitle.smokeTestFailed')
    case 'dim-mismatch':
      return t('embedder:failedTitle.dimMismatch')
    case 'runtime-write-failed':
      return t('embedder:failedTitle.runtimeWriteFailed')
    case 'persist-failed':
      return t('embedder:failedTitle.persistFailed')
    case 'embedder-error':
      return t('embedder:failedTitle.embedderError')
  }
}

function Body(
  props: EmbedderDownloadDialogViewProps & {
    scrolledTitle: ReactNode
    hfInputValue: string
    onHfInputChange: (value: string) => void
  },
) {
  const { state } = props
  switch (state.kind) {
    case 'hf-input':
      return (
        // Gives way to a soft keyboard. Web clips scroller edges: the inset, margin-cancelled,
        // clears the field's 3px focus ring.
        <ScrollView
          keyboardShouldPersistTaps="handled"
          className="shrink grow-0 web:-m-1"
          contentContainerClassName="gap-4 web:p-1"
        >
          {props.scrolledTitle}
          <HfInputBody
            value={props.hfInputValue}
            onChange={props.onHfInputChange}
            onSubmit={props.onSubmitHfInput}
          />
        </ScrollView>
      )
    case 'resolving':
      return <ResolvingBody />
    case 'card-fetch':
      return <CardFetchBody source={state.meta.source} />
    case 'license':
      return (
        <LicenseBody
          meta={state.meta}
          licenseText={state.licenseText}
          licenseName={state.licenseName}
          licenseKind={state.licenseKind}
          licenseLink={state.licenseLink}
        />
      )
    case 'ep-picker':
      return (
        <EpPickerBody
          title={props.scrolledTitle}
          hf={state.hf}
          executionProviders={props.executionProviders}
          onConfirmOptions={props.onConfirmOptions}
          onCancel={props.onCancel}
        />
      )
    case 'import-confirm':
      return (
        <ImportConfirmBody
          title={props.scrolledTitle}
          bundle={state.bundle}
          values={state.values}
          failure={state.failure}
          executionProviders={props.executionProviders}
          findCollision={props.findCollision}
          onConfirmImport={props.onConfirmImport}
          onCancel={props.onCancel}
        />
      )
    case 'importing':
      return <ImportingBody phase={state.phase} ep={state.values.options.ep} />
    case 'downloading':
      return (
        <DownloadingBody progressByFile={state.progressByFile} totalBytes={state.meta.sizeBytes} />
      )
    case 'verifying':
      return <VerifyingBody verifyByFile={state.verifyByFile} />
    case 'done':
      return <DoneBody />
    case 'declined':
      return null
    case 'failed':
      return (
        // The technical detail has no ceiling, so it scrolls above the footer.
        <ScrollView keyboardShouldPersistTaps="handled" className="shrink grow-0">
          <FailedBody reason={state.reason} executionProviders={props.executionProviders} />
        </ScrollView>
      )
  }
}

function HfInputBody({
  value,
  onChange,
  onSubmit,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: (id: string) => void
}) {
  const parsed = parseHfModelInput(value)
  const refused = value.trim() !== '' && !parsed.ok
  return (
    <View className="gap-3">
      <Text variant="secondary" size="sm">
        {t('embedder:hfInput.hint')}
      </Text>
      <View className="gap-1.5">
        <Text size="sm" variant="muted">
          {t('embedder:hf.inputLabel')}
        </Text>
        <Input
          testID="embedder-hf-input"
          aria-label={t('embedder:hf.inputLabel')}
          placeholder={t('embedder:hfInput.placeholder')}
          value={value}
          onChangeText={onChange}
          autoCapitalize="none"
          autoCorrect={false}
          aria-invalid={refused}
          onSubmitEditing={() => {
            if (parsed.ok) onSubmit(parsed.id)
          }}
        />
        {refused ? (
          <Text size="sm" className="text-danger">
            {t('embedder:hf.invalidId')}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

function ResolvingBody() {
  return (
    <View className="items-center gap-3 py-6">
      <Spinner />
      <Text variant="muted">{t('embedder:resolving')}</Text>
    </View>
  )
}

function CardFetchBody({ source }: { source: string }) {
  return (
    <View className="items-center gap-3 py-6">
      <Spinner />
      <Text variant="muted">{t('embedder:cardFetch.loading', { source })}</Text>
    </View>
  )
}

// Short of height, the license region gives way to this floor first, then what stands above it.
const REGION_GIVES_WAY = 'min-h-24 shrink-[1000]'

// Model cards are markdown + embedded HTML; standard license text stays in the
// mono ScrollView above because markdown rendering would reflow its
// hard-wrapped plain text. The WebView owns its scrolling on native, so the
// fixed height replaces the ScrollView's max-height.
function ModelCardRegion({ markdown, sourceUrl }: { markdown: string; sourceUrl: string }) {
  const { theme } = useTheme()
  const accentOverride = appSettingsStore.useAppSettings((s) => s.appearance.accentOverride ?? null)
  // Native WebView boot takes seconds; overlay a spinner until the document
  // reports its first paint (reader pattern). Web renders inline — no boot.
  const [painted, setPainted] = useState(Platform.OS === 'web')
  const handleFirstPaint = useCallback(() => setPainted(true), [])
  // Allow only the document's own initial load (reader pattern); link taps
  // route through onOpenLink instead of navigating the WebView.
  const documentUrlRef = useRef<string | null>(null)
  const handleShouldStartLoad = useCallback((request: { url: string }) => {
    if (documentUrlRef.current != null) return request.url === documentUrlRef.current
    if (/^(file:|about:|https?:\/\/localhost[:/])/i.test(request.url)) {
      documentUrlRef.current = request.url
      return true
    }
    return false
  }, [])
  const openLink = useCallback((url: string) => openExternalUrl(url), [])
  return (
    <View
      className={cn(
        'relative overflow-hidden rounded-md border border-border bg-bg-sunken',
        REGION_GIVES_WAY,
        Platform.select({ web: 'h-[40vh]', default: 'h-96' }),
      )}
    >
      <ModelCardDocument
        markdown={markdown}
        themeId={theme.id}
        accentOverride={accentOverride}
        hostIsWebView={Platform.OS !== 'web'}
        linkBase={sourceUrl.endsWith('/') ? sourceUrl : `${sourceUrl}/`}
        onOpenLink={openLink}
        onFirstPaint={handleFirstPaint}
        dom={{
          scrollEnabled: false,
          style: { flex: 1 },
          onShouldStartLoadWithRequest: handleShouldStartLoad,
        }}
      />
      {!painted ? (
        <View className="absolute inset-0 items-center justify-center">
          <Spinner />
        </View>
      ) : null}
    </View>
  )
}

function LicenseBody({
  meta,
  licenseText,
  licenseName,
  licenseKind,
  licenseLink,
}: ModelCardResult) {
  const isModelCard = licenseKind === 'model-card'
  return (
    <View className="shrink gap-3">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="shrink grow-0"
        contentContainerClassName="gap-3"
      >
        <View className="gap-1">
          <Text size="sm">
            <Text variant="muted">{t('embedder:license.sourceLabel')}</Text>
            {meta.source}
          </Text>
          <Text size="sm">
            <Text variant="muted">{t('embedder:license.revisionLabel')}</Text>
            {meta.revision}
          </Text>
          <Text size="sm">
            <Text variant="muted">{t('embedder:license.sizeLabel')}</Text>
            {t('embedder:license.sizeValue', {
              size: byteSizeLabel(meta.sizeBytes),
              count: meta.fileCount,
            })}
          </Text>
        </View>
        <Text size="sm" className="font-semibold">
          {isModelCard
            ? t('embedder:license.modelCardHeading', {
                name: licenseName || t('embedder:license.unspecified'),
              })
            : t('embedder:license.licenseHeading', {
                name: licenseName || t('embedder:license.noneSpecified'),
              })}
        </Text>
      </ScrollView>
      {isModelCard ? (
        <ModelCardRegion markdown={licenseText} sourceUrl={meta.source} />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          accessibilityLabel={t('embedder:license.a11yRegion')}
          className={cn(
            'rounded-md border border-border bg-bg-sunken',
            REGION_GIVES_WAY,
            Platform.select({ web: 'max-h-[40vh]', default: 'max-h-96' }),
          )}
          // Padding must live on the content container: on the scroll container
          // itself, Android clips the scrollable extent by the padding and the
          // content tail becomes unreachable.
          contentContainerClassName="p-3"
        >
          <Text size="sm" className="font-mono">
            {licenseText}
          </Text>
        </ScrollView>
      )}
      {isModelCard && licenseName ? (
        <View className="gap-1">
          <Text size="sm" variant="muted">
            {t('embedder:license.modelCardNotice')}
          </Text>
          {licenseLink ? (
            <TextLink
              label={t('embedder:license.viewTerms')}
              onPress={() => openExternalUrl(licenseLink)}
              className="self-start"
            />
          ) : null}
        </View>
      ) : null}
      {!licenseName ? (
        <Text size="sm" variant="muted">
          {t('embedder:license.noLicenseWarning')}
        </Text>
      ) : null}
    </View>
  )
}

function toHfOptions(values: InstallOptionsFormValues): HfInstallOptions {
  return {
    ep: values.ep,
    documentPrefix: values.documentPrefix,
    queryPrefix: values.queryPrefix,
    graphRepoPath: values.graphRepoPath,
  }
}

function EpPickerBody({
  title,
  hf,
  executionProviders,
  onConfirmOptions,
  onCancel,
}: {
  title: ReactNode
  hf: HfSeed
  executionProviders: readonly ExecutionProviderName[]
  onConfirmOptions: (options: HfInstallOptions) => void
  onCancel: () => void
}) {
  return (
    <InstallOptionsForm
      intro={
        <>
          {title}
          <Text variant="secondary" size="sm">
            {t('embedder:options.hint')}
          </Text>
        </>
      }
      defaultValues={{ ...hf.options, modelId: hf.model.id }}
      graphs={hf.model.graphs}
      executionProviders={executionProviders}
      submitLabel={t('embedder:options.continue')}
      onSubmit={(values) => onConfirmOptions(toHfOptions(values))}
      onCancel={onCancel}
    />
  )
}

function epLabel(ep: ExecutionProviderName): string {
  return t(`embedder:executionProvider.option.${ep}` as const)
}

function importSetProblemLine(problem: ImportSetProblem): string {
  switch (problem.kind) {
    case 'graph-count':
      return t('embedder:import.setGraphCount', { found: problem.count })
    case 'missing':
      return t('embedder:import.setMissing', { files: problem.files.join(', ') })
    case 'unexpected':
      return t('embedder:import.setUnexpected', { files: problem.files.join(', ') })
  }
}

function importFailureLead(failure: ImportFailure, oneEp: boolean): string {
  switch (failure.kind) {
    case 'stage-failed':
      return t('embedder:import.stageFailed')
    case 'smoke-test-failed':
      if (oneEp) {
        return failure.filesRemoved
          ? t('embedder:import.smokeFailedOneEp')
          : t('embedder:import.smokeFailedOneEpKept')
      }
      return failure.filesRemoved
        ? t('embedder:import.smokeFailed', { ep: epLabel(failure.ep) })
        : t('embedder:import.smokeFailedKept', { ep: epLabel(failure.ep) })
    case 'persist-failed':
      return failure.filesRemoved
        ? t('embedder:import.persistFailed')
        : t('embedder:import.persistFailedKept')
  }
}

function modelIdRefusal(
  id: string,
  findCollision: (id: string) => InstallCollision | null,
): string | null {
  if (id === '') return null
  if (!isValidModelId(id)) return t('embedder:import.invalidId')
  const collision = findCollision(id)
  if (collision === null) return null
  return collision.kind === 'catalog'
    ? t('embedder:import.inCatalog')
    : t('embedder:import.alreadyInstalled')
}

function ImportModelIdField({
  control,
  findCollision,
}: {
  control: Control<InstallOptionsFormValues>
  findCollision: (id: string) => InstallCollision | null
}) {
  return (
    <Controller
      control={control}
      name="modelId"
      render={({ field }) => {
        const refusal = modelIdRefusal(field.value, findCollision)
        return (
          <View className="gap-1.5">
            <Text size="sm" variant="muted">
              {t('embedder:import.modelIdLabel')}
            </Text>
            <Input
              testID="embedder-import-model-id"
              aria-label={t('embedder:import.modelIdLabel')}
              placeholder={t('embedder:hfInput.placeholder')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              autoCapitalize="none"
              autoCorrect={false}
              aria-invalid={refusal !== null}
            />
            {refusal !== null ? (
              <Text size="sm" className="text-danger">
                {refusal}
              </Text>
            ) : null}
          </View>
        )
      }}
    />
  )
}

function ImportConfirmBody({
  title,
  bundle,
  values,
  failure,
  executionProviders,
  findCollision,
  onConfirmImport,
  onCancel,
}: {
  title: ReactNode
  bundle: ImportBundle
  values: ImportValues
  failure: ImportFailure | null
  executionProviders: readonly ExecutionProviderName[]
  findCollision: (id: string) => InstallCollision | null
  onConfirmImport: (values: ImportValues) => void
  onCancel: () => void
}) {
  const problem = importSetProblem(bundle.files)
  return (
    <InstallOptionsForm
      intro={
        <>
          {title}
          <Text variant="secondary" size="sm">
            {t('embedder:import.attestation')}
          </Text>
          <View className="gap-1">
            <Text size="sm" variant="muted">
              {t('embedder:import.filesLabel')}
            </Text>
            {bundle.files.map((f) => (
              <Text key={f.name} size="sm">
                {t('embedder:import.fileRow', {
                  name: f.name,
                  size: byteSizeLabel(f.sizeBytes),
                })}
              </Text>
            ))}
          </View>
          {problem !== null ? (
            <View className="gap-1">
              <Text size="sm" className="text-danger">
                {t('embedder:import.incompleteSet')}
              </Text>
              <Text size="sm" className="text-danger">
                {importSetProblemLine(problem)}
              </Text>
            </View>
          ) : null}
          {failure !== null ? (
            <View className="gap-1 rounded-md border border-danger p-3">
              <Text size="sm" className="text-danger">
                {importFailureLead(failure, executionProviders.length <= 1)}
              </Text>
              <TechnicalDetail detail={failure.message} />
            </View>
          ) : null}
        </>
      }
      defaultValues={{ ...values.options, modelId: values.modelId, graphRepoPath: '' }}
      executionProviders={executionProviders}
      submitLabel={t('embedder:action.import')}
      submitTestID="embedder-import-submit"
      canSubmit={(form) =>
        problem === null && isValidModelId(form.modelId) && findCollision(form.modelId) === null
      }
      modelIdField={(control) => (
        <ImportModelIdField control={control} findCollision={findCollision} />
      )}
      onSubmit={(form) =>
        onConfirmImport({
          modelId: form.modelId,
          options: {
            ep: form.ep,
            documentPrefix: form.documentPrefix,
            queryPrefix: form.queryPrefix,
          },
        })
      }
      onCancel={onCancel}
    />
  )
}

function ImportingBody({
  phase,
  ep,
}: {
  phase: 'copying' | 'testing' | 'saving'
  ep: ExecutionProviderName
}) {
  const line =
    phase === 'copying'
      ? t('embedder:import.copying')
      : phase === 'testing'
        ? t('embedder:import.testing', { ep: epLabel(ep) })
        : t('embedder:import.saving')
  return (
    <View className="items-center gap-3 py-6">
      <Spinner />
      <Text variant="muted">{line}</Text>
    </View>
  )
}

function DownloadingBody({
  progressByFile,
  totalBytes,
}: {
  progressByFile: Record<string, FileProgress>
  totalBytes: number
}) {
  const entries = Object.entries(progressByFile)
  // Done files keep counting via their preserved bytesTotal; the denominator
  // is the catalog's total so the line is stable from the first render.
  const received = entries.reduce((acc, [, p]) => {
    if (p.kind === 'downloading') return acc + p.bytesReceived
    if (p.kind === 'done') return acc + (p.bytesTotal ?? 0)
    return acc
  }, 0)
  // The catalog's file count is provider-supplied, so the list has no ceiling and must
  // scroll inside the capped panel rather than push the footer out of it.
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="shrink"
      contentContainerClassName="gap-3"
    >
      {entries.map(([file, progress]) => (
        <View key={file} className="gap-1">
          <View className="flex-row justify-between">
            <Text size="sm">{file}</Text>
            <Text size="sm" variant="muted">
              {progress.kind === 'waiting' && t('embedder:downloading.waiting')}
              {progress.kind === 'downloading' && formatFilePercent(progress)}
              {progress.kind === 'done' && t('embedder:downloading.done')}
            </Text>
          </View>
          <View className="h-1 rounded-full bg-bg-sunken">
            <View
              className="h-1 rounded-full bg-accent"
              style={{ width: progressBarWidth(progress) }}
            />
          </View>
        </View>
      ))}
      <Text size="sm" variant="muted">
        {t('embedder:downloading.total', {
          received: byteSizeLabel(received),
          total: byteSizeLabel(totalBytes),
        })}
      </Text>
    </ScrollView>
  )
}

// A server that omits content-length reports the total as -1 (desktop) or 0
// (native): both make the naive percentage Infinity or NaN, which renders as a
// broken bar and an "Infinity%" label.
function knownTotal(progress: { bytesTotal?: number }): number | null {
  const total = progress.bytesTotal
  return total !== undefined && Number.isFinite(total) && total > 0 ? total : null
}

function formatFilePercent(progress: { bytesReceived: number; bytesTotal: number }): string {
  const total = knownTotal(progress)
  if (total === null)
    return t('embedder:downloading.unknownSize', {
      received: byteSizeLabel(progress.bytesReceived),
    })
  const pct = Math.min(100, Math.round((progress.bytesReceived / total) * 100))
  return `${pct}%`
}

function progressBarWidth(progress: FileProgress): `${number}%` {
  if (progress.kind === 'done') return '100%'
  if (progress.kind !== 'downloading') return '0%'
  const total = knownTotal(progress)
  // Indeterminate: a thin sliver rather than a bar that reads as complete.
  if (total === null) return '10%'
  return `${Math.min(100, (progress.bytesReceived / total) * 100)}%`
}

// `hashed` carries no pass/fail mark: nothing was published to check the file against.
const VERIFY_GLYPH: Record<VerifyResult, string> = {
  ok: '✓ ',
  fail: '✗ ',
  pending: '… ',
  hashed: '· ',
}

function verifyLabel(status: VerifyResult): string {
  switch (status) {
    case 'ok':
      return t('embedder:verifying.ok')
    case 'fail':
      return t('embedder:verifying.fail')
    case 'pending':
      return t('embedder:verifying.pending')
    case 'hashed':
      return t('embedder:verifying.hashed')
  }
}

function VerifyingBody({ verifyByFile }: { verifyByFile: Record<string, VerifyResult> }) {
  const entries = Object.entries(verifyByFile)
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="shrink"
      contentContainerClassName="gap-2"
    >
      {entries.map(([file, status]) => (
        <View key={file} className="flex-row items-center gap-2">
          <Text>{`${VERIFY_GLYPH[status]}${file}`}</Text>
          <Text variant="muted" size="sm">
            {verifyLabel(status)}
          </Text>
        </View>
      ))}
    </ScrollView>
  )
}

function DoneBody() {
  return (
    <View className="items-center gap-2 py-4">
      <Text>{t('embedder:done')}</Text>
    </View>
  )
}

// Untranslatable payload (an OS errno, a third-party message) is labelled as
// technical detail rather than presented as the explanation — the explanation
// itself comes from the failure's code.
function TechnicalDetail({ detail }: { detail: string }) {
  return (
    <View className="gap-1">
      <Text size="xs" variant="muted">
        {t('embedder:failure.technicalDetail')}
      </Text>
      <Text className="font-mono" size="sm">
        {detail}
      </Text>
    </View>
  )
}

function resolveFailedLead(cause: ResolveFailCause): string {
  switch (cause) {
    case 'not-found':
      return t('embedder:hf.notFound')
    case 'gated':
      return t('embedder:hf.gated')
    case 'unreachable':
      return t('embedder:hf.unreachable')
    case 'rate-limited':
      return t('embedder:hf.rateLimited')
    case 'refused':
      return t('embedder:hf.refused')
  }
}

function downloadHint(reason: Extract<FailReason, { kind: 'download-failed' }>): string {
  if (reason.code === 'disk' && !reason.filesRemoved)
    return t('embedder:failure.downloadHintDiskKept')
  if (reason.code === 'invalid-request' && reason.path === 'hf-id') {
    return t('embedder:failure.downloadHintInvalidRequestHf')
  }
  return t(`embedder:failure.downloadHint.${reason.code}` as const)
}

function hashMismatchHint(reason: Extract<FailReason, { kind: 'hash-mismatch' }>): string {
  if (reason.path === 'hf-id') {
    return reason.filesRemoved
      ? t('embedder:failure.hashMismatchHintHf')
      : t('embedder:failure.hashMismatchHintHfKept')
  }
  return reason.filesRemoved
    ? t('embedder:failure.hashMismatchHint')
    : t('embedder:failure.hashMismatchHintKept')
}

function FailedBody({
  reason,
  executionProviders,
}: {
  reason: FailReason
  executionProviders: readonly ExecutionProviderName[]
}) {
  switch (reason.kind) {
    case 'cancelled':
      return <Text variant="muted">{t('embedder:failure.cancelled')}</Text>
    case 'card-fetch-failed':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.cardFetchLead')}</Text>
          <TechnicalDetail detail={reason.message} />
          <Text variant="muted" size="sm">
            {t('embedder:failure.cardFetchHint')}
          </Text>
        </View>
      )
    case 'resolve-failed':
      return (
        <View className="gap-2">
          <Text>{resolveFailedLead(reason.cause)}</Text>
          {reason.message !== '' ? <TechnicalDetail detail={reason.message} /> : null}
        </View>
      )
    case 'collision':
      return (
        <Text>
          {reason.collision.kind === 'catalog'
            ? t('embedder:hf.inCatalog')
            : t('embedder:hf.alreadyInstalled', { model: reason.modelId })}
        </Text>
      )
    case 'download-failed':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.downloadLead', { file: reason.failingFile })}</Text>
          <Text variant="muted" size="sm">
            {downloadHint(reason)}
          </Text>
          <TechnicalDetail detail={reason.detail} />
        </View>
      )
    case 'validation-failed':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.validationLead')}</Text>
          <Text variant="muted" size="sm">
            {t('embedder:failure.validationMissing', { files: reason.missingFiles.join(', ') })}
          </Text>
          <Text variant="muted" size="sm">
            {t('embedder:failure.validationHint')}
          </Text>
        </View>
      )
    case 'hash-mismatch':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.hashMismatchLead', { file: reason.failingFile })}</Text>
          <Text variant="muted" size="sm">
            {hashMismatchHint(reason)}
          </Text>
        </View>
      )
    case 'verify-error':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.verifyErrorLead', { file: reason.failingFile })}</Text>
          <Text variant="muted" size="sm">
            {t('embedder:failure.verifyErrorHint')}
          </Text>
          <TechnicalDetail detail={reason.message} />
        </View>
      )
    case 'smoke-test-failed': {
      const otherEp = reason.epPicked && executionProviders.length > 1
      return (
        <View className="gap-2">
          <Text>
            {otherEp
              ? t('embedder:failure.smokeTestLeadEp', { ep: epLabel(reason.ep) })
              : t('embedder:failure.smokeTestLead')}
          </Text>
          <Text variant="muted" size="sm">
            {smokeTestHint(otherEp, reason.filesRemoved)}
          </Text>
          <TechnicalDetail detail={reason.message} />
        </View>
      )
    }
    case 'dim-mismatch':
      return (
        <View className="gap-2">
          <Text>
            {t('embedder:failure.dimMismatchLead', { dim: reason.dim, expected: reason.expected })}
          </Text>
          <Text variant="muted" size="sm">
            {reason.filesRemoved
              ? t('embedder:failure.dimMismatchHint')
              : t('embedder:failure.dimMismatchHintKept')}
          </Text>
        </View>
      )
    case 'runtime-write-failed':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.runtimeWriteLead')}</Text>
          <Text variant="muted" size="sm">
            {reason.filesRemoved
              ? t('embedder:failure.runtimeWriteHint')
              : t('embedder:failure.runtimeWriteHintKept')}
          </Text>
          <TechnicalDetail detail={reason.message} />
        </View>
      )
    case 'persist-failed':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.persistLead')}</Text>
          <Text variant="muted" size="sm">
            {reason.filesRemoved
              ? t('embedder:failure.persistHint')
              : t('embedder:failure.persistHintKept')}
          </Text>
          <TechnicalDetail detail={reason.message} />
        </View>
      )
    case 'embedder-error':
      return (
        <View className="gap-2">
          <Text>{t('embedder:failure.embedderErrorLead')}</Text>
          <TechnicalDetail detail={reason.message} />
        </View>
      )
  }
}

function smokeTestHint(otherEp: boolean, filesRemoved: boolean): string {
  if (otherEp) {
    return filesRemoved
      ? t('embedder:failure.smokeTestHintOtherEp')
      : t('embedder:failure.smokeTestHintOtherEpKept')
  }
  return filesRemoved
    ? t('embedder:failure.smokeTestHint')
    : t('embedder:failure.smokeTestHintKept')
}

function isRetryable(reason: FailReason): boolean {
  return (
    reason.kind === 'card-fetch-failed' ||
    (reason.kind === 'resolve-failed' && reason.cause !== 'refused') ||
    reason.kind === 'download-failed' ||
    reason.kind === 'verify-error'
  )
}

function Footer(props: EmbedderDownloadDialogViewProps & { hfInputValue: string }) {
  const { state } = props
  switch (state.kind) {
    case 'hf-input': {
      const parsed = parseHfModelInput(props.hfInputValue)
      return (
        <DialogFooter>
          <Button variant="secondary" onPress={props.onCancel}>
            <Text>{t('embedder:action.cancel')}</Text>
          </Button>
          <Button
            variant="primary"
            disabled={!parsed.ok}
            onPress={() => {
              if (parsed.ok) props.onSubmitHfInput(parsed.id)
            }}
          >
            <Text>{t('embedder:action.continue')}</Text>
          </Button>
        </DialogFooter>
      )
    }
    case 'resolving':
    case 'card-fetch':
    case 'importing':
      return (
        <DialogFooter>
          <Button variant="secondary" onPress={props.onCancel}>
            <Text>{t('embedder:action.cancel')}</Text>
          </Button>
        </DialogFooter>
      )
    case 'license':
      return (
        <DialogFooter>
          <Button variant="secondary" onPress={props.onDeclineLicense}>
            <Text>{t('embedder:action.decline')}</Text>
          </Button>
          <Button variant="primary" onPress={props.onAcceptLicense}>
            <Text>{t('embedder:action.accept')}</Text>
          </Button>
        </DialogFooter>
      )
    case 'ep-picker':
    case 'import-confirm':
      return null
    case 'downloading':
      return (
        <DialogFooter>
          <Button variant="secondary" onPress={props.onCancel}>
            <Text>{t('embedder:action.cancelDownload')}</Text>
          </Button>
        </DialogFooter>
      )
    case 'verifying':
      // Hashing a 300MB file is long enough that an unexplained dead dialog
      // reads as a hang; Escape/back already work, this makes it discoverable.
      return (
        <DialogFooter>
          <Button variant="secondary" onPress={props.onCancel}>
            <Text>{t('embedder:action.cancel')}</Text>
          </Button>
        </DialogFooter>
      )
    case 'done':
    case 'declined':
      return null
    case 'failed':
      if (state.reason.kind === 'collision' && state.reason.collision.kind === 'catalog') {
        const catalogId = state.reason.collision.entry.id
        return (
          <DialogFooter>
            <Button variant="secondary" onPress={props.onClose}>
              <Text>{t('embedder:action.close')}</Text>
            </Button>
            <Button variant="primary" onPress={() => props.onUseCurated(catalogId)}>
              <Text>{t('embedder:hf.useCurated')}</Text>
            </Button>
          </DialogFooter>
        )
      }
      if (isRetryable(state.reason)) {
        return (
          <DialogFooter>
            <Button variant="secondary" onPress={props.onCancel}>
              <Text>{t('embedder:action.cancel')}</Text>
            </Button>
            <Button variant="primary" onPress={props.onRetry}>
              <Text>{t('embedder:action.retry')}</Text>
            </Button>
          </DialogFooter>
        )
      }
      return (
        <DialogFooter>
          <Button variant="primary" onPress={props.onClose}>
            <Text>{t('embedder:action.close')}</Text>
          </Button>
        </DialogFooter>
      )
  }
}

type EmbedderDownloadDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Memoize it: a new object restarts the run (embedder-download.md → Open items). */
  init: DialogInit
  driver: DialogDriver
  onResolve: (result: DialogResolution) => void
  /** Once an install's commit lands, before its resolution, and even after an unmount that skips
   *  the resolution: the host's follow-ups to an install belong here. */
  onCommitted?: (modelId: string) => void
  /** Ids an HF-id or import install must not take; the panel builds it from the installed listing.
   *  Default: the catalog and the removal mark only. */
  findCollision?: (id: string) => InstallCollision | null
  /** One or none hides every EP select. Default: this platform's table. */
  executionProviders?: readonly ExecutionProviderName[]
}

function collisionWithCatalogOrMark(id: string): InstallCollision | null {
  return findInstallCollision(id, [])
}

type Dispatch = (action: DialogAction) => void

/** What a download installs; each source fixes which parts it has. */
type DownloadRun =
  | { kind: 'catalog'; entry: CatalogEntry; license: AcceptedLicense }
  | { kind: 'hf-id'; hf: ResolvedHfModel; license: AcceptedLicense; options: HfInstallOptions }

type InstallSession = {
  /** Set whole by the step that settles it: Accept on a catalog license, Continue in ep-picker. */
  run: DownloadRun | null
  /** The folder a step writes and the driver writing it: what an abandon cleans up. */
  folder: { modelId: string; driver: DialogDriver } | null
  /** The step in flight; cancel and unmount await it before the cleanup. */
  step: Promise<void> | undefined
  /** What a cancel must stop before it awaits the step. */
  transfer: 'download' | 'stage' | null
  /** Set by cancel or unmount: no step dispatches after it. */
  abandoned: boolean
  /** Settles on abandon: a step waiting on the model's cleanups must not wait on its own. */
  whenAbandoned: Promise<void>
  signalAbandoned: () => void
  /** An HF-id run clears a leftover partial before its first download; a Retry clears again only
   *  if that clear failed. */
  leftoverCleared: boolean
  /** A retryable failure kept its bytes for Retry: leaving the dialog instead still deletes them. */
  keptPartial: boolean
  /** Set once persistInstall is called, cleared when the user starts a new attempt: a cancel from
   *  an in-progress state meanwhile waits for the commit's outcome, even one not yet rendered. */
  persisting: boolean
  /** Set once persistInstall resolves: the folder holds an install, so nothing is left to clean. */
  committed: boolean
}

type StepContext = {
  session: InstallSession
  driver: DialogDriver
  isCancelled: () => boolean
  dispatch: Dispatch
}

function newSession(): InstallSession {
  let signalAbandoned = () => {}
  const whenAbandoned = new Promise<void>((resolve) => {
    signalAbandoned = resolve
  })
  return {
    run: null,
    folder: null,
    step: undefined,
    transfer: null,
    abandoned: false,
    whenAbandoned,
    signalAbandoned,
    leftoverCleared: false,
    keptPartial: false,
    persisting: false,
    committed: false,
  }
}

function ensureSession(ref: RefObject<InstallSession | null>): InstallSession {
  if (ref.current === null) ref.current = newSession()
  return ref.current
}

function trackStep(session: InstallSession, step: Promise<void>): void {
  session.step = step
  void step.then(() => {
    if (session.step === step) session.step = undefined
  })
}

/** Resolves whether the folder is gone: a delete that failed or kept it resolves false. */
function cleanUp(driver: DialogDriver, modelId: string): Promise<boolean> {
  return runModelCleanup(modelId, () => driver.deletePartial(modelId))
}

// Unlike a best-effort cleanup this delete must land: a stale .part left behind could resume.
async function clearLeftoverPartial(driver: DialogDriver, modelId: string): Promise<void> {
  let failure: unknown = null
  const cleared = await runModelCleanup(modelId, async () => {
    try {
      return await driver.deletePartial(modelId)
    } catch (err) {
      failure = err
      throw err
    }
  })
  if (cleared) return
  const detail =
    failure === null ? `The leftover files of ${modelId} were kept` : messageOf(failure)
  throw new EmbedderDownloadError('leftover-kept', detail)
}

/**
 * Stops the transfer, awaits its step and earlier cleanups, then deletes the partial; registers at
 * once so a new attempt waits from the abandon. `onDisk` cleans up even between steps.
 */
function abandonRun(session: InstallSession, onDisk = false): Promise<void> {
  if (session.abandoned) return Promise.resolve()
  session.abandoned = true
  session.signalAbandoned()
  const { folder, step, transfer } = session
  if (
    folder === null ||
    session.committed ||
    (step === undefined && !onDisk && !session.keptPartial)
  ) {
    return Promise.resolve()
  }
  const { modelId, driver } = folder
  return runModelCleanup(modelId, async (earlier) => {
    try {
      if (transfer === 'download') await driver.cancelDownload(modelId)
      if (transfer === 'stage') await driver.cancelStage(modelId)
    } catch (err) {
      logger.warn('embedder.cancel_failed', { modelId, error: messageOf(err) })
    }
    await step
    await earlier
    return driver.deletePartial(modelId)
  }).then(() => {})
}

// Past persistInstall the import's only failure is the commit's own.
function commitResolutionOf(state: DialogState): DialogResolution | null {
  if (state.kind === 'import-confirm' && state.failure !== null) {
    const { failure } = state
    const filesRemoved = failure.kind !== 'stage-failed' && failure.filesRemoved
    return {
      kind: 'error',
      reason: { kind: 'persist-failed', message: failure.message, filesRemoved },
    }
  }
  return resolutionOf(state)
}

function resolutionOf(state: DialogState): DialogResolution | null {
  switch (state.kind) {
    case 'done':
      return { kind: 'installed', modelId: state.modelId, meta: state.meta }
    case 'declined':
      return { kind: 'declined' }
    case 'failed':
      return state.reason.kind === 'cancelled'
        ? { kind: 'cancelled' }
        : { kind: 'error', reason: state.reason }
    default:
      return null
  }
}

async function fetchCatalogCard(ctx: {
  driver: DialogDriver
  entry: CatalogEntry
  isCancelled: () => boolean
  dispatch: Dispatch
}): Promise<void> {
  const { driver, entry, isCancelled, dispatch } = ctx
  try {
    const card = await driver.fetchModelCard({ kind: 'catalog', entry })
    if (isCancelled()) return
    dispatch({
      type: 'card-fetched',
      ...card,
      variant: 'catalog',
    })
  } catch (err) {
    if (isCancelled()) return
    dispatch({ type: 'card-fetch-failed', message: messageOf(err) })
  }
}

function resolveFailureAction(failure: HfResolveFailure): DialogAction {
  switch (failure.kind) {
    case 'not-found':
    case 'gated':
      return { type: 'resolve-failed', cause: failure.kind, message: '' }
    case 'unreachable':
    case 'rate-limited':
    case 'refused':
      return { type: 'resolve-failed', cause: failure.kind, message: failure.message }
    case 'validation-failed':
      return { type: 'validation-failed', missingFiles: failure.missingFiles }
    case 'invalid-file-name':
      return { type: 'validation-failed', missingFiles: [failure.fileName] }
  }
}

function hfSeed(model: ResolvedHfModel, ep: ExecutionProviderName): HfSeed {
  return {
    model,
    options: { ep, documentPrefix: '', queryPrefix: '', graphRepoPath: model.graphs[0].repoPath },
  }
}

async function resolveHfStep(ctx: {
  driver: DialogDriver
  input: string
  findCollision: (id: string) => InstallCollision | null
  defaultEp: ExecutionProviderName
  isCancelled: () => boolean
  dispatch: Dispatch
}): Promise<void> {
  const { driver, input, findCollision, defaultEp, isCancelled, dispatch } = ctx
  try {
    const result = await driver.resolveHfModel(input)
    if (isCancelled()) return
    if (!result.ok) {
      dispatch(resolveFailureAction(result.failure))
      return
    }
    const model = result.model
    const collision = findCollision(model.id)
    if (collision !== null) {
      dispatch({ type: 'collision', modelId: model.id, collision })
      return
    }
    // The license dialog totals the default graph's plan: the graph is picked after it.
    const card = await driver.fetchModelCard({
      kind: 'hf-id',
      id: model.id,
      revision: model.revision,
      sourceUrl: model.sourceUrl,
      ...hfDownloadSize(model, model.graphs[0]),
    })
    if (isCancelled()) return
    dispatch({
      type: 'card-fetched',
      ...card,
      variant: 'hf-id',
      hf: hfSeed(model, defaultEp),
    })
  } catch (err) {
    if (isCancelled()) return
    const cause = err instanceof HfStatusError ? hfStatusCause(err.status) : null
    dispatch({ type: 'resolve-failed', cause: cause ?? 'unreachable', message: messageOf(err) })
  }
}

type InstallTarget =
  | { ok: true; run: DownloadRun; modelId: string; plan: readonly DownloadPlanRow[] }
  | { ok: false; message: string }

// The run is read back from the session, outside the reducer's types: a step that finds none fails
// before it does any work, not after a download.
function installTarget(run: DownloadRun | null): InstallTarget {
  if (run === null) return { ok: false, message: 'Nothing to download: no install was confirmed.' }
  if (run.kind === 'hf-id') {
    const graph = pickedGraph(run.hf, run.options.graphRepoPath)
    return { ok: true, run, modelId: run.hf.id, plan: hfInstallPlan(run.hf, graph) }
  }
  const entry = getCatalogEntry(run.entry.id)
  if (entry === undefined) return { ok: false, message: `${run.entry.id} is not in the catalog.` }
  return { ok: true, run, modelId: entry.id, plan: buildDownloadPlan(entry) }
}

async function runDownloadStep(
  ctx: StepContext & {
    path: DownloadPath
    modelId: string
    plan: readonly DownloadPlanRow[]
    clearLeftover: boolean
  },
): Promise<void> {
  const { session, driver, path, modelId, plan, clearLeftover, isCancelled, dispatch } = ctx
  session.keptPartial = false
  const at: { entered: boolean; file: string } = { entered: false, file: '' }
  try {
    await withLocalModelHold(modelId, async () => {
      at.entered = true
      await Promise.race([awaitModelCleanup(modelId), session.whenAbandoned])
      if (clearLeftover && !isCancelled()) {
        at.file = plan[0]?.fileName ?? ''
        await clearLeftoverPartial(driver, modelId)
        session.leftoverCleared = true
      }
      session.transfer = 'download'
      for (const planned of plan) {
        if (isCancelled()) return
        at.file = planned.fileName
        await driver.downloadFile({
          modelId,
          row: planned,
          onProgress: (bytesReceived, bytesTotal) => {
            if (isCancelled()) return
            dispatch({
              type: 'download-progress',
              file: planned.fileName,
              bytesReceived,
              bytesTotal,
            })
          },
        })
        if (isCancelled()) return
        dispatch({ type: 'download-complete', file: planned.fileName })
      }
      if (!isCancelled()) dispatch({ type: 'all-downloaded' })
    })
  } catch (err) {
    if (isCancelled()) return
    const detail = messageOf(err)
    if (!at.entered) {
      dispatch({ type: 'embedder-error', message: detail })
      return
    }
    if (err instanceof HashMismatchError) {
      logger.error('embedder.hash_mismatch', { file: at.file, sha256: err.sha256 })
      const filesRemoved = await cleanUp(driver, modelId)
      if (!isCancelled()) dispatch({ type: 'verify-failed', path, file: at.file, filesRemoved })
      return
    }
    const code = downloadFailureCode(err)
    logger.error('embedder.download_failed', { file: at.file, code, error: detail })
    // Kept bytes let a retry resume, but on a full disk they only hold the space.
    let filesRemoved = false
    if (code === 'disk') filesRemoved = await cleanUp(driver, modelId)
    else session.keptPartial = true
    dispatch({ type: 'download-failed', path, file: at.file, code, detail, filesRemoved })
  } finally {
    session.transfer = null
  }
}

function prefixesOf(options: InstallOptions): { documentPrefix?: string; queryPrefix?: string } {
  return {
    ...(options.documentPrefix !== '' ? { documentPrefix: options.documentPrefix } : {}),
    ...(options.queryPrefix !== '' ? { queryPrefix: options.queryPrefix } : {}),
  }
}

function persistArgs(args: {
  run: DownloadRun
  modelId: string
  plan: readonly DownloadPlanRow[]
  dim: number
  hashes: Readonly<Record<string, string>>
}): PersistInstallArgs {
  const { run, modelId, plan, dim, hashes } = args
  const files = plan.map((planned) => planned.fileName)
  const timestamp = Date.now()
  if (run.kind === 'catalog') {
    return {
      source: 'catalog',
      modelId,
      licenseText: run.license.text,
      attestation: {
        source: 'catalog',
        timestamp,
        sourceUrl: run.entry.source,
        revision: run.entry.revision,
      },
      manifest: { source: 'catalog', dim, files },
    }
  }
  return {
    source: 'hf-id',
    modelId,
    licenseText: run.license.text,
    attestation: {
      source: 'hf-id',
      timestamp,
      licenseName: run.license.name,
      licenseKind: run.license.kind,
      sourceUrl: run.hf.sourceUrl,
      revision: run.hf.revision,
      files: { ...hashes },
    },
    manifest: { source: 'hf-id', dim, files, ...prefixesOf(run.options) },
  }
}

type CommitPhase = 'runtime' | 'smoke' | 'persist'

const COMMIT_FAILURE_EVENT = {
  runtime: 'embedder.runtime_write_failed',
  smoke: 'embedder.smoke_test_failed',
  persist: 'embedder.persist_failed',
} as const satisfies Record<CommitPhase, `embedder.${string}`>

function commitFailureAction(
  phase: CommitPhase,
  err: unknown,
  ctx: { ep: ExecutionProviderName; epPicked: boolean; filesRemoved: boolean },
): DialogAction {
  const message = messageOf(err)
  switch (phase) {
    case 'runtime':
      return { type: 'runtime-write-failed', message, filesRemoved: ctx.filesRemoved }
    case 'smoke':
      return err instanceof CatalogDimMismatchError
        ? {
            type: 'dim-mismatch',
            dim: err.dim,
            expected: err.expected,
            filesRemoved: ctx.filesRemoved,
          }
        : { type: 'smoke-test-failed', ...ctx, message }
    case 'persist':
      return { type: 'persist-failed', message, filesRemoved: ctx.filesRemoved }
  }
}

async function commitInstall(
  ctx: StepContext & {
    run: DownloadRun
    modelId: string
    plan: readonly DownloadPlanRow[]
    defaultEp: ExecutionProviderName
    hashes: Readonly<Record<string, string>>
    onCommitted: (modelId: string) => void
  },
): Promise<void> {
  const { session, driver, run, modelId, plan, defaultEp, hashes, isCancelled, dispatch } = ctx
  const ep = run.kind === 'hf-id' ? run.options.ep : defaultEp
  const at: { entered: boolean; phase: CommitPhase } = { entered: false, phase: 'runtime' }
  let committed = false
  try {
    committed = await withLocalModelHold(modelId, async () => {
      at.entered = true
      if (run.kind === 'hf-id') await driver.writeRuntimeEp({ modelId, ep: run.options.ep })
      if (isCancelled()) return false
      at.phase = 'smoke'
      const smoke = await driver.smokeTestEmbed({ modelId })
      const catalogEntry = run.kind === 'catalog' ? getCatalogEntry(run.entry.id) : undefined
      const dim =
        catalogEntry === undefined ? smoke.dim : requireCatalogDim(catalogEntry, smoke.dim).dim
      if (isCancelled()) return false
      at.phase = 'persist'
      const args = persistArgs({ run, modelId, plan, dim, hashes })
      session.persisting = true
      await driver.persistInstall(args)
      session.committed = true
      return true
    })
  } catch (err) {
    if (isCancelled()) return
    const message = messageOf(err)
    if (!at.entered) {
      dispatch({ type: 'embedder-error', message })
      return
    }
    logger.error(COMMIT_FAILURE_EVENT[at.phase], { modelId, ep, error: message })
    // The cleanup's eviction also drops a session that built and then failed at run time.
    const filesRemoved = await cleanUp(driver, modelId)
    if (isCancelled()) return
    dispatch(
      commitFailureAction(at.phase, err, { ep, epPicked: run.kind === 'hf-id', filesRemoved }),
    )
    return
  }
  if (!committed) return
  ctx.onCommitted(modelId)
  if (!isCancelled()) dispatch({ type: 'all-verified', modelId })
}

async function runVerifyStep(
  ctx: StepContext & {
    run: DownloadRun
    modelId: string
    plan: readonly DownloadPlanRow[]
    defaultEp: ExecutionProviderName
    onCommitted: (modelId: string) => void
  },
): Promise<void> {
  const { session, driver, run, modelId, plan, isCancelled, dispatch } = ctx
  const hashes: Record<string, string> = {}
  for (const planned of plan) {
    if (isCancelled()) return
    let hash: string
    try {
      hash = await driver.computeSha256({ modelId, fileName: planned.fileName })
    } catch (err) {
      if (isCancelled()) return
      const message = messageOf(err)
      logger.error('embedder.verify_failed', { file: planned.fileName, error: message })
      // Not a mismatch: the digest was never computed, so the bytes stay for a retry.
      session.keptPartial = true
      dispatch({ type: 'verify-error', file: planned.fileName, message })
      return
    }
    if (isCancelled()) return
    if (planned.expectedSha256 !== null && hash !== planned.expectedSha256) {
      logger.error('embedder.hash_mismatch', { file: planned.fileName })
      const filesRemoved = await cleanUp(driver, modelId)
      if (!isCancelled()) {
        dispatch({ type: 'verify-failed', path: run.kind, file: planned.fileName, filesRemoved })
      }
      return
    }
    hashes[planned.fileName] = hash
    dispatch({
      type: 'verify-progress',
      file: planned.fileName,
      result: planned.expectedSha256 === null ? 'hashed' : 'ok',
    })
  }
  await commitInstall({ ...ctx, hashes })
}

type ImportPhase = 'copying' | 'runtime' | 'testing' | 'saving'

function importFailureOf(
  phase: ImportPhase,
  ep: ExecutionProviderName,
  message: string,
  filesRemoved: boolean,
): ImportFailure {
  switch (phase) {
    case 'copying':
    case 'runtime':
      return { kind: 'stage-failed', message }
    case 'testing':
      return { kind: 'smoke-test-failed', ep, message, filesRemoved }
    case 'saving':
      return { kind: 'persist-failed', message, filesRemoved }
  }
}

/** Confirm, copy, write the picked EP, smoke test under it, commit: the custom-import order. */
async function runImportStep(
  ctx: StepContext & {
    modelId: string
    bundle: ImportBundle
    options: InstallOptions
    onCommitted: (modelId: string) => void
  },
): Promise<void> {
  const { session, driver, modelId, bundle, options, isCancelled, dispatch } = ctx
  const at: { entered: boolean; staged: boolean; phase: ImportPhase } = {
    entered: false,
    staged: false,
    phase: 'copying',
  }
  let committed = false
  try {
    committed = await withLocalModelHold(modelId, async () => {
      at.entered = true
      await Promise.race([awaitModelCleanup(modelId), session.whenAbandoned])
      if (isCancelled()) return false
      // A leftover partial under the id goes first; deletePartial keeps a folder holding meta.json.
      await cleanUp(driver, modelId)
      if (isCancelled()) return false
      at.staged = true
      session.transfer = 'stage'
      const staged = await driver.stageImport({ modelId, bundle })
      session.transfer = null
      if (isCancelled()) return false
      at.phase = 'runtime'
      await driver.writeRuntimeEp({ modelId, ep: options.ep })
      if (isCancelled()) return false
      at.phase = 'testing'
      dispatch({ type: 'import-phase', phase: 'testing' })
      const smoke = await driver.smokeTestEmbed({ modelId })
      if (isCancelled()) return false
      at.phase = 'saving'
      dispatch({ type: 'import-phase', phase: 'saving' })
      session.persisting = true
      await driver.persistInstall({
        source: 'custom-import',
        modelId,
        licenseText: null,
        attestation: {
          source: 'custom-import',
          timestamp: Date.now(),
          userAttested: true,
          files: Object.fromEntries(staged.map((file) => [file.fileName, file.sha256])),
        },
        manifest: {
          source: 'custom-import',
          dim: smoke.dim,
          files: staged.map((file) => file.fileName),
          ...prefixesOf(options),
        },
      })
      session.committed = true
      return true
    })
  } catch (err) {
    if (isCancelled()) return
    const message = messageOf(err)
    if (!at.entered) {
      dispatch({ type: 'embedder-error', message })
      return
    }
    logger.error('embedder.import_failed', {
      modelId,
      phase: at.phase,
      ep: options.ep,
      error: message,
    })
    // The cleanup's eviction drops a session that failed at run time, so a retry builds afresh.
    const filesRemoved = at.staged && (await cleanUp(driver, modelId))
    if (isCancelled()) return
    dispatch({
      type: 'import-failed',
      failure: importFailureOf(at.phase, options.ep, message, filesRemoved),
    })
    return
  } finally {
    session.transfer = null
  }
  if (!committed) return
  ctx.onCommitted(modelId)
  if (!isCancelled()) dispatch({ type: 'all-verified', modelId })
}

export function EmbedderDownloadDialog({
  open,
  onOpenChange,
  init,
  driver,
  onResolve,
  onCommitted,
  findCollision = collisionWithCatalogOrMark,
  executionProviders = executionProvidersFor(embedderPlatformKey()),
}: EmbedderDownloadDialogProps) {
  const defaultEp: ExecutionProviderName = executionProviders[0] ?? 'cpu'
  const [state, dispatch] = useReducer(reducer, init, (first: DialogInit) =>
    initialState(first, defaultEp),
  )
  const sessionRef = useRef<InstallSession | null>(null)
  const resolvedRef = useRef(false)
  const closeOnCommitRef = useRef(false)
  // Read when a commit lands, which may be after this dialog unmounted.
  const onCommittedRef = useRef(onCommitted)
  useLayoutEffect(() => {
    onCommittedRef.current = onCommitted
  }, [onCommitted])
  const reportCommitted = useCallback((modelId: string) => onCommittedRef.current?.(modelId), [])

  // A session per mount: a remount (StrictMode, Fast Refresh) finds the one its unmount abandoned.
  // Declared before every step effect so it runs first; the confirmed run carries over.
  useEffect(() => {
    sessionRef.current = { ...newSession(), run: sessionRef.current?.run ?? null }
  }, [])

  const cardFetching = state.kind === 'card-fetch'
  useEffect(() => {
    if (!cardFetching || init.kind !== 'catalog') return
    let cancelled = false
    void fetchCatalogCard({ driver, entry: init.entry, isCancelled: () => cancelled, dispatch })
    return () => {
      cancelled = true
    }
  }, [cardFetching, driver, init])

  const resolvingInput = state.kind === 'resolving' ? state.input : null
  useEffect(() => {
    if (resolvingInput === null) return
    const session = ensureSession(sessionRef)
    let cancelled = false
    void resolveHfStep({
      driver,
      input: resolvingInput,
      findCollision,
      defaultEp,
      isCancelled: () => cancelled || session.abandoned,
      dispatch,
    })
    return () => {
      cancelled = true
    }
  }, [resolvingInput, driver, findCollision, defaultEp])

  const downloading = state.kind === 'downloading'
  useEffect(() => {
    if (!downloading) return
    const session = ensureSession(sessionRef)
    const target = installTarget(session.run)
    if (!target.ok) {
      dispatch({ type: 'embedder-error', message: target.message })
      return
    }
    session.folder = { modelId: target.modelId, driver }
    dispatch({ type: 'files-planned', files: target.plan.map((planned) => planned.fileName) })
    const clearLeftover = target.run.kind === 'hf-id' && !session.leftoverCleared
    let cancelled = false
    trackStep(
      session,
      runDownloadStep({
        session,
        driver,
        path: target.run.kind,
        modelId: target.modelId,
        plan: target.plan,
        clearLeftover,
        isCancelled: () => cancelled || session.abandoned,
        dispatch,
      }),
    )
    return () => {
      cancelled = true
    }
  }, [downloading, driver, init])

  const verifying = state.kind === 'verifying'
  useEffect(() => {
    if (!verifying) return
    const session = ensureSession(sessionRef)
    const target = installTarget(session.run)
    if (!target.ok) {
      dispatch({ type: 'embedder-error', message: target.message })
      return
    }
    let cancelled = false
    trackStep(
      session,
      runVerifyStep({
        session,
        driver,
        run: target.run,
        modelId: target.modelId,
        plan: target.plan,
        defaultEp,
        onCommitted: reportCommitted,
        isCancelled: () => cancelled || session.abandoned,
        dispatch,
      }),
    )
    return () => {
      cancelled = true
    }
  }, [verifying, driver, init, defaultEp, reportCommitted])

  const importValues = state.kind === 'importing' ? state.values : null
  useEffect(() => {
    if (importValues === null || init.kind !== 'import') return
    const session = ensureSession(sessionRef)
    session.folder = { modelId: importValues.modelId, driver }
    let cancelled = false
    trackStep(
      session,
      runImportStep({
        session,
        driver,
        modelId: importValues.modelId,
        bundle: init.bundle,
        options: importValues.options,
        onCommitted: reportCommitted,
        isCancelled: () => cancelled || session.abandoned,
        dispatch,
      }),
    )
    return () => {
      cancelled = true
    }
  }, [importValues, driver, init, reportCommitted])

  // An unmount mid-step (App Settings closed under the dialog) cancels and cleans up too.
  useEffect(() => {
    const session = ensureSession(sessionRef)
    return () => {
      void abandonRun(session)
    }
  }, [])

  useEffect(() => {
    if (resolvedRef.current) return
    const settled =
      state.kind === 'done' ||
      state.kind === 'declined' ||
      (state.kind === 'failed' && state.reason.kind === 'cancelled')
    if (!settled) return
    const result = resolutionOf(state)
    if (result === null) return
    resolvedRef.current = true
    onResolve(result)
  }, [state, onResolve])

  // A cancel during persistInstall: the dialog closes on the commit's real outcome.
  useEffect(() => {
    if (!closeOnCommitRef.current) return
    const result = commitResolutionOf(state)
    if (result === null) return
    closeOnCommitRef.current = false
    if (!resolvedRef.current) {
      resolvedRef.current = true
      onResolve(result)
    }
    onOpenChange(false)
  }, [state, onResolve, onOpenChange])

  const fireResolveOnce = (result: DialogResolution) => {
    if (resolvedRef.current) return
    resolvedRef.current = true
    onResolve(result)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && !resolvedRef.current) {
      if (state.kind === 'failed') {
        void abandonRun(ensureSession(sessionRef))
        const result = resolutionOf(state)
        if (result !== null) fireResolveOnce(result)
      } else if (state.kind === 'license') {
        dispatch({ type: 'license-declined' })
        // Resolve here, not from the effect: the host unmounts this component
        // on the onOpenChange below, so the effect never gets to run.
        fireResolveOnce({ kind: 'declined' })
      } else if (state.kind !== 'done' && state.kind !== 'declined') {
        if (
          ensureSession(sessionRef).persisting &&
          (state.kind === 'verifying' || state.kind === 'importing')
        ) {
          // The commit may already have landed: reporting `cancelled` could hide an install.
          closeOnCommitRef.current = true
          return
        }
        const onDisk =
          state.kind === 'downloading' || state.kind === 'verifying' || state.kind === 'importing'
        void abandonRun(ensureSession(sessionRef), onDisk)
        dispatch({ type: 'cancel' })
        fireResolveOnce({ kind: 'cancelled' })
      }
    }
    onOpenChange(next)
  }

  // An HF-id license carries on into ep-picker; its run is settled there.
  const acceptLicense = () => {
    if (state.kind === 'license' && state.variant === 'catalog' && init.kind === 'catalog') {
      ensureSession(sessionRef).run = {
        kind: 'catalog',
        entry: init.entry,
        license: acceptedLicense(state),
      }
    }
    dispatch({ type: 'license-accepted' })
  }

  const confirmOptions = (options: HfInstallOptions) => {
    if (state.kind === 'ep-picker') {
      ensureSession(sessionRef).run = {
        kind: 'hf-id',
        hf: state.hf.model,
        license: state.license,
        options,
      }
    }
    dispatch({ type: 'ep-confirmed', options })
  }

  const confirmImport = (values: ImportValues) => {
    ensureSession(sessionRef).persisting = false
    dispatch({ type: 'import-confirmed', values })
  }

  const retry = () => {
    ensureSession(sessionRef).persisting = false
    dispatch({ type: 'retry' })
  }

  const routeToCurated = (catalogId: string) => {
    fireResolveOnce({ kind: 'use-curated', catalogId })
    onOpenChange(false)
  }

  return (
    <EmbedderDownloadDialogView
      open={open}
      onOpenChange={handleOpenChange}
      state={state}
      executionProviders={executionProviders}
      findCollision={findCollision}
      onAcceptLicense={acceptLicense}
      onDeclineLicense={() => handleOpenChange(false)}
      onSubmitHfInput={(input) => dispatch({ type: 'submit-hf-input', input })}
      onConfirmOptions={confirmOptions}
      onConfirmImport={confirmImport}
      onUseCurated={routeToCurated}
      onCancel={() => handleOpenChange(false)}
      onRetry={retry}
      onClose={() => handleOpenChange(false)}
    />
  )
}

export type { EmbedderDownloadDialogProps }
