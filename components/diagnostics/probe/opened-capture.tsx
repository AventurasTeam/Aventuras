import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { useReclaimLostFocus } from '@/components/ui/focus-hand-off'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import type { StoredCapture } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withSimulateLeft,
  type ProbeOpenCapture,
  type ProbeSimulation,
  type ProbeSlot,
  type ProbeView,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { CaptureHeader } from './capture-header'
import { slotStillNames, withViewOf } from './capture-view'
import { EmptyWithAction } from './empty-with-action'
import type { SimulationOutcome } from './simulate/outcome'
import { draftProblems } from './simulate/simulate-edit'
import { SimulatedCapture } from './simulate/simulated-capture'
import { useSimulation, type ShownSimulation } from './simulate/use-simulation'
import { UnreadableCapture } from './unreadable-capture'
import { useOpenedCapture, type OpenedCaptureRead } from './use-opened-capture'
import { useRowSheet } from '../row-disclosure'

/** A read can settle once another capture is open, whose step isn't this one's to drop. */
function withStepDropped(slot: ProbeSlot, branchId: string, captureId: string): ProbeSlot {
  return slotStillNames(slot, { branchId, captureId }) ? withSimulateLeft(slot) : slot
}

/** No result can come of a payload nobody can read. The hub on top alone writes the shared slot. */
function useDropUnreadableStep(
  { branchId, captureId, simulate }: ProbeOpenCapture,
  { status }: OpenedCaptureRead,
  focused: boolean,
): void {
  const lost = simulate !== null && (status === 'older-version' || status === 'damaged')
  useEffect(() => {
    if (!lost || !focused) return
    diagnosticsHubStore.setSlot('probe', (slot) => withStepDropped(slot, branchId, captureId))
  }, [lost, focused, branchId, captureId])
}

/** Once per result: `useSimulation` keeps one through each redraw and a cover. */
function useLogFailedSimulation(
  { branchId, captureId }: ProbeOpenCapture,
  outcome: SimulationOutcome | null,
): void {
  const failed = outcome?.kind === 'damaged' ? outcome : null
  useEffect(() => {
    if (failed === null) return
    logger.error('app.probe_simulate_failed', {
      branchId,
      captureId,
      error: messageOf(failed.error),
    })
  }, [failed, branchId, captureId])
}

const holdsBadValue = (payload: ProbeCapturePayload, { draft }: ProbeSimulation): boolean =>
  Object.keys(draftProblems(payload, draft)).length > 0

type BodyState = ShownSimulation & {
  /** The phone's values Sheet, which the header opens and the body draws. */
  valuesOpen: boolean
  onValuesOpenChange: (open: boolean) => void
}

function ReadyCapture({
  open,
  capture,
  ...state
}: { open: ProbeOpenCapture; capture: StoredCapture } & BodyState): ReactElement {
  const { branchId, captureId } = open
  const view = diagnosticsHubStore.useHub((hub) => hub.slots.probe.view)
  // Never on `open`: it holds the draft, and a new setter at each keystroke redraws all of
  // `Selected`.
  const onViewChange = useCallback(
    (next: ProbeView) =>
      diagnosticsHubStore.setSlot('probe', (slot) =>
        withViewOf(slot, { branchId, captureId }, next),
      ),
    [branchId, captureId],
  )
  return (
    <SimulatedCapture
      open={open}
      capture={capture}
      view={view}
      onViewChange={onViewChange}
      {...state}
    />
  )
}

function CaptureBody({
  open,
  read,
  ...state
}: { open: ProbeOpenCapture; read: OpenedCaptureRead } & BodyState): ReactElement | null {
  switch (read.status) {
    case 'loading':
      return null
    case 'ready':
      return <ReadyCapture open={open} capture={read.capture} {...state} />
    case 'failed':
      return (
        <EmptyWithAction
          title={t('diagnostics:probe.capture.failed')}
          label={t('diagnostics:probe.capture.retry')}
          onPress={read.retry}
        />
      )
    case 'older-version':
      return <UnreadableCapture sentence={t('diagnostics:probe.capture.unreadable.olderVersion')} />
    case 'damaged':
      return <UnreadableCapture sentence={t('diagnostics:probe.capture.unreadable.damaged')} />
  }
}

/** The capture the slot names, in the list's place. */
export function OpenedCapture({ open }: { open: ProbeOpenCapture }): ReactElement {
  const { branchId, captureId, simulate } = open
  const focused = useIsRouteFocused()
  const read = useOpenedCapture({ branchId, captureId })
  useDropUnreadableStep(open, read, focused)
  const payload = read.status === 'ready' ? read.capture.payload : null
  const held = payload !== null && simulate !== null && holdsBadValue(payload, simulate)
  const simulation = useSimulation(payload, simulate?.applied ?? null, held)
  useLogFailedSimulation(open, simulation.outcome)
  const captureKey = `${branchId}:${captureId}`
  // The capture this hub last had the focus with. A covered one shares the slot, and draws the
  // sections of no other until it is shown again.
  const [shownKey, setShownKey] = useState(focused ? captureKey : null)
  if (focused && shownKey !== captureKey) setShownKey(captureKey)

  const phone = useTier() === 'phone'
  const simulatedKey = phone && simulate !== null && payload !== null ? captureKey : null
  // Whose step the values Sheet was opened over, on phone: a later step, another capture's, or a
  // return to phone width starts closed.
  const [valuesOver, setValuesOver] = useState<string | null>(null)
  if (valuesOver !== null && valuesOver !== simulatedKey) setValuesOver(null)
  const setValuesOpen = (next: boolean) => setValuesOver(next ? simulatedKey : null)
  const values = useRowSheet(valuesOver !== null, setValuesOpen)

  // `Retry` goes as its read lands.
  const root = useRef<View>(null)
  useReclaimLostFocus(root, String(read.status === 'failed'))

  return (
    <View
      ref={root}
      testID="diagnostics-opened-capture"
      className="min-h-0 flex-1 web:outline-none"
    >
      {/* Keyed: another capture can open under this body, and must not find its confirm open. */}
      <CaptureHeader
        key={`header ${captureKey}`}
        open={open}
        read={read}
        // Damage leaves no panel to open.
        onOpenValues={simulation.outcome?.kind === 'damaged' ? null : () => setValuesOpen(true)}
      />
      {/* Never a scroller: the sections scroll inside it, their table virtualized. */}
      <View key={captureKey} className="min-h-0 flex-1 overflow-hidden">
        {shownKey === captureKey ? (
          <CaptureBody
            open={open}
            read={read}
            {...simulation}
            valuesOpen={values.open}
            onValuesOpenChange={setValuesOpen}
          />
        ) : null}
      </View>
    </View>
  )
}
