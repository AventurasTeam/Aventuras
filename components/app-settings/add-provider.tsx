import { ChevronDown, Plus } from 'lucide-react-native'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactElement,
  type RefObject,
} from 'react'
import {
  Platform,
  Pressable,
  View,
  type TextInput,
  type TextInputKeyPressEvent,
  type View as RNView,
} from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useHeldUntilDismissed, type HeldUntilDismissed } from '@/hooks/use-held-until-dismissed'
import { useTier } from '@/hooks/use-tier'
import type { ProviderType } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { endpointToAdd } from './provider-card-draft'

export type AddProviderControlProps = {
  /** Listed in this order; the Providers panel passes `BUILT_PROVIDER_TYPES`. */
  types: readonly ProviderType[]
  /** Controlled, so the panel can open the picker for an `add=1` link. */
  open: boolean
  onOpenChange: (open: boolean) => void
  onAddNative: (type: Exclude<ProviderType, 'openai-compatible'>) => void
  /**
   * The endpoint trimmed, and only an `http://` or `https://` URL. Resolves whether the add landed,
   * and never rejects: the endpoint dialog closes on true and keeps the text on false.
   */
  onAddCompatible: (endpoint: string) => Promise<boolean>
  /** Filled with the `+ Add provider ▾` button, a focus target that outlives any card. */
  triggerRef?: RefObject<RNView | null>
}

type PickerArmProps = {
  label: string
  /** The `+ Add provider ▾` button, slotted into the arm's trigger. */
  button: ReactElement
  types: readonly ProviderType[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** False for a row pressed after this opening's pick, which the arm then ignores. */
  claimPick: () => boolean
  onPick: (type: ProviderType) => void
}

// The web panel fills the viewport less its inset below `sm` (dialog.tsx), so web caps it bare.
const DIALOG_PANEL_CLASS = cn('sm:max-w-[400px]', Platform.select({ web: 'max-w-[400px]' }))

/**
 * `+ Add provider ▾`: a type picker, a Popover on desktop and tablet and a short bottom Sheet on
 * phone. OpenAI-compatible first asks for its endpoint in a modal.
 */
export function AddProviderControl({
  types,
  open,
  onOpenChange,
  onAddNative,
  onAddCompatible,
  triggerRef,
}: AddProviderControlProps): ReactElement {
  const isPhone = useTier() === 'phone'
  // Above the arm swap: a tier flip unmounts the Sheet, and a run it holds still has to go.
  const afterDismiss = useHeldUntilDismissed(isPhone)
  const [askingEndpoint, setAskingEndpoint] = useState(false)

  // A closing Sheet's rows stay touchable through its exit, so a double tap would add twice.
  const picked = useRef(false)
  useEffect(() => {
    if (open) picked.current = false
  }, [open])
  const claimPick = () => {
    if (picked.current) return false
    picked.current = true
    return true
  }

  const pick = (type: ProviderType) => {
    if (type === 'openai-compatible') setAskingEndpoint(true)
    else onAddNative(type)
  }

  const arm: PickerArmProps = {
    label: t('settings:providers.add.pickerLabel'),
    button: (
      <Button ref={triggerRef} variant="secondary" size="sm">
        <Icon as={Plus} size="sm" />
        <Text>{t('settings:providers.add.button')}</Text>
        <Icon as={ChevronDown} size="sm" />
      </Button>
    ),
    types,
    open,
    onOpenChange,
    claimPick,
    onPick: pick,
  }

  return (
    <>
      {isPhone ? <SheetPicker {...arm} afterDismiss={afterDismiss} /> : <PopoverPicker {...arm} />}
      {askingEndpoint ? (
        <AddEndpointDialog onAdd={onAddCompatible} onClose={() => setAskingEndpoint(false)} />
      ) : null}
    </>
  )
}

// The endpoint dialog opens as this Popover closes; Radix would hand focus back to the trigger
// behind it a tick after the dialog's field took it.
function keepFocusAnotherSurfaceTook(event: Event) {
  const active = document.activeElement
  if (active && active !== document.body) event.preventDefault()
}

function PopoverPicker({
  label,
  button,
  types,
  open,
  onOpenChange,
  claimPick,
  onPick,
}: PickerArmProps) {
  const triggerRef = useRef<ComponentRef<typeof PopoverTrigger>>(null)
  const openRef = useRef(open)
  useLayoutEffect(() => {
    openRef.current = open
  }, [open])

  // The Root has no controlled `open`: the prop drives it through the trigger's handle.
  useEffect(() => {
    if (open) triggerRef.current?.open()
    else triggerRef.current?.close()
  }, [open])

  // The handle's open/close echo back through here; only a change the prop doesn't hold is news.
  const report = (next: boolean) => {
    if (next !== openRef.current) onOpenChange(next)
  }

  return (
    <Popover ariaLabel={label} onOpenChange={report} onCloseAutoFocus={keepFocusAnotherSurfaceTook}>
      <PopoverTrigger ref={triggerRef} asChild>
        {button}
      </PopoverTrigger>
      <PopoverContent align="start" accessibilityRole="menu" className="w-64 p-1">
        <View className="flex-col">
          {types.map((type) => (
            <TypeRow
              key={type}
              type={type}
              isPhone={false}
              onSelect={() => {
                if (!claimPick()) return
                triggerRef.current?.close()
                onPick(type)
              }}
            />
          ))}
        </View>
      </PopoverContent>
    </Popover>
  )
}

function SheetPicker({
  label,
  button,
  types,
  open,
  onOpenChange,
  claimPick,
  onPick,
  afterDismiss,
}: PickerArmProps & { afterDismiss: HeldUntilDismissed }) {
  const change = (next: boolean) => {
    if (next) afterDismiss.clear()
    onOpenChange(next)
  }
  return (
    <Sheet open={open} onOpenChange={change} ariaLabel={label}>
      <SheetTrigger asChild>{button}</SheetTrigger>
      <SheetContent size="auto" onDismissed={afterDismiss.runHeld}>
        <View className="flex-col py-1">
          {types.map((type) => (
            <TypeRow
              key={type}
              type={type}
              isPhone
              onSelect={() => {
                if (!claimPick()) return
                change(false)
                // layout.md → Stacking: the Sheet dismisses before the modal it leads to opens.
                if (type === 'openai-compatible') afterDismiss.hold(() => onPick(type))
                else onPick(type)
              }}
            />
          ))}
        </View>
      </SheetContent>
    </Sheet>
  )
}

function TypeRow({
  type,
  isPhone,
  onSelect,
}: {
  type: ProviderType
  isPhone: boolean
  onSelect: () => void
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      onPress={onSelect}
      className={cn(
        'justify-center rounded-sm px-row-x-md py-row-y-md active:bg-tint-press',
        isPhone ? 'min-h-control-lg' : 'min-h-control-md',
        Platform.select({ web: 'cursor-pointer hover:bg-tint-hover' }),
      )}
    >
      <Text size="sm" className="font-medium">
        {t(`settings:providers.types.${type}`)}
      </Text>
    </Pressable>
  )
}

function AddEndpointDialog({
  onAdd,
  onClose,
}: {
  onAdd: (endpoint: string) => Promise<boolean>
  onClose: () => void
}) {
  // One input with a submit: component state, not a form (code-conventions.md → Forms).
  const [endpoint, setEndpoint] = useState('')
  const [adding, setAdding] = useState(false)
  const fieldRef = useRef<TextInput>(null)
  // An autoFocus field takes focus before the dialog reads its openers and hides the menu row it
  // opened from, so close focus would find nothing (overlays.md → Close focus). Native: autoFocus.
  const focusField = (event: Event) => {
    event.preventDefault()
    fieldRef.current?.focus()
  }
  const toAdd = endpointToAdd(endpoint)
  const valid = toAdd !== null
  const reason = t('settings:providers.add.endpoint.invalid')
  const add = async () => {
    if (toAdd === null || adding) return
    setAdding(true)
    if (await onAdd(toAdd)) onClose()
    else setAdding(false)
  }
  // RN-Web blurs after Enter whatever `submitBehavior` says, dropping focus out of the dialog.
  const submitOnWeb = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
    event.preventDefault?.()
    void add()
  }
  return (
    <Dialog
      open
      // A running add can't be abandoned, so closing waits for it (overlays.md → Dialog — Busy).
      onOpenChange={(next) => {
        if (!next && !adding) onClose()
      }}
    >
      <DialogContent
        className={DIALOG_PANEL_CLASS}
        onOpenAutoFocus={focusField}
        busy={adding}
        closeDisabled={adding}
      >
        <DialogHeader>
          <DialogTitle>{t('settings:providers.add.endpoint.title')}</DialogTitle>
          <DialogDescription>{t('settings:providers.add.endpoint.description')}</DialogDescription>
        </DialogHeader>
        <FormRow
          label={t('settings:providers.add.endpoint.label')}
          required
          stacked
          error={endpoint.trim() !== '' && !valid ? reason : undefined}
        >
          <Input
            // On native, Input's own ref syncs the text; a passed one would replace it.
            {...(Platform.OS === 'web' ? { ref: fieldRef } : null)}
            aria-label={t('settings:providers.add.endpoint.label')}
            value={endpoint}
            onChangeText={setEndpoint}
            placeholder={t('settings:providers.add.endpoint.placeholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onSubmitEditing={() => void add()}
            onKeyPress={submitOnWeb}
            submitBehavior="submit"
            returnKeyType="done"
            autoFocus={Platform.OS !== 'web'}
          />
        </FormRow>
        <DialogFooter>
          <Button variant="secondary" disabled={adding} onPress={onClose}>
            <Text>{t('settings:providers.add.endpoint.cancel')}</Text>
          </Button>
          <Button
            variant="primary"
            disabled={!valid}
            disabledReason={valid ? undefined : reason}
            loading={adding}
            onPress={() => void add()}
          >
            <Text>{t('settings:providers.add.endpoint.confirm')}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
