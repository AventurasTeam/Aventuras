import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import {
  createEmbedderDownloadDriver,
  isInstalledModelReady,
  listInstalledLocal,
  type ReadyInstalledModel,
} from '@/lib/embedder'

type FileCost = { fileName: string; ms: number }

type Report =
  | {
      modelId: string
      files: FileCost[]
      totalMs: number
      longestFrameGapMs: number
      tapsMs: number[]
    }
  | { modelId: string; error: string }

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

const round = (ms: number): number => Math.round(ms * 10) / 10

// Hashes every file of the model through the driver's own verify call. The longest gap between
// animation frames is the JS thread's longest stall; a tap's time shows whether it landed mid-hash.
async function measureModel(model: ReadyInstalledModel, taps: number[]): Promise<Report> {
  const driver = createEmbedderDownloadDriver()
  const files: FileCost[] = []
  let lastFrame = performance.now()
  let longestGap = 0
  let watching = true
  const onFrame = () => {
    const now = performance.now()
    longestGap = Math.max(longestGap, now - lastFrame)
    lastFrame = now
    if (watching) requestAnimationFrame(onFrame)
  }
  requestAnimationFrame(onFrame)
  taps.length = 0
  const start = performance.now()
  try {
    for (const fileName of model.files) {
      const fileStart = performance.now()
      await driver.computeSha256({ modelId: model.id, fileName })
      files.push({ fileName, ms: round(performance.now() - fileStart) })
    }
  } finally {
    watching = false
    // The frame callback still pending would sample the last stretch only after the report.
    longestGap = Math.max(longestGap, performance.now() - lastFrame)
  }
  return {
    modelId: model.id,
    files,
    totalMs: round(performance.now() - start),
    longestFrameGapMs: round(longestGap),
    tapsMs: taps.map((at) => round(at - start)),
  }
}

function linesOf(report: Report): string[] {
  if ('error' in report) return [`${report.modelId}: ${report.error}`]
  return [
    `${report.modelId}: ${report.totalMs} ms; longest frame gap ${report.longestFrameGapMs} ms`,
    ...report.files.map((file) => `${file.fileName}: ${file.ms} ms`),
    `taps at ${report.tapsMs.join(', ') || 'none'} ms after the start`,
  ]
}

// Desktop's verify returns the digest main recorded while downloading; its driver refuses any other file.
export default function HashCostDevRoute() {
  if (Platform.OS === 'web') {
    return (
      <View className="flex-1 gap-4 bg-bg-base p-4">
        <Text size="lg">Hash cost — {Platform.OS}</Text>
        <Text variant="muted" size="sm">
          Native only: desktop hashes a model as it downloads, so its verify reads nothing back.
        </Text>
      </View>
    )
  }
  return <NativeHashCost />
}

function NativeHashCost() {
  const [models, setModels] = useState<ReadyInstalledModel[]>([])
  const [listError, setListError] = useState<string | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [tapCount, setTapCount] = useState(0)
  const taps = useRef<number[]>([])

  useEffect(() => {
    listInstalledLocal()
      .then((installed) => setModels(installed.filter(isInstalledModelReady)))
      .catch((e: unknown) => setListError(messageOf(e)))
  }, [])

  const measure = useCallback((model: ReadyInstalledModel) => {
    setRunningId(model.id)
    setReport(null)
    measureModel(model, taps.current)
      .catch((e: unknown): Report => ({ modelId: model.id, error: messageOf(e) }))
      .then((next) => {
        // One short line each: Android's logcat cuts a long line.
        for (const line of linesOf(next)) console.log(`[hash-cost] ${Platform.OS} ${line}`)
        setReport(next)
      })
      .finally(() => setRunningId(null))
  }, [])

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="flex-1 bg-bg-base"
      contentContainerClassName="gap-4 p-4"
    >
      <Text size="lg">Hash cost — {Platform.OS}</Text>
      <Text variant="muted" size="sm">
        Hashes each file of an installed model the way the download dialog verifies it, timing each
        file and the JS thread&apos;s longest stall. Tap the button below while it runs: a tap that
        lands mid-hash shows a time under the total.
      </Text>
      {listError ? (
        <Text size="sm" className="text-danger">
          {listError}
        </Text>
      ) : null}
      {models.map((model) => (
        <View key={model.id} className="flex-row items-center gap-2">
          <Text size="sm" className="flex-1">
            {model.id} · {Math.round(model.sizeBytes / 1e6)} MB
          </Text>
          <Button
            variant="secondary"
            size="sm"
            accessibilityLabel={`Measure ${model.id}`}
            loading={runningId === model.id}
            disabled={runningId !== null}
            onPress={() => measure(model)}
          >
            <Text>Measure</Text>
          </Button>
        </View>
      ))}
      <Button
        variant="secondary"
        accessibilityLabel="Tap while it hashes"
        onPress={() => {
          taps.current.push(performance.now())
          setTapCount((count) => count + 1)
        }}
      >
        <Text>Tap while it hashes ({tapCount})</Text>
      </Button>
      {report
        ? linesOf(report).map((line) => (
            <Text key={line} variant="muted" size="xs" selectable>
              {line}
            </Text>
          ))
        : null}
    </ScrollView>
  )
}
