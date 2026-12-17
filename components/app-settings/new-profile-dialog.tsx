import { useRef, useState, type ReactElement } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Platform, type TextInput, type TextInputKeyPressEvent } from 'react-native'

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
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { sameProfileName } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type NewProfileForm = { name: string; description: string }

export type NewProfileInput = { name: string; description?: string }

/**
 * `ok` and `stale` landed (the dialog closes); `failed` wrote nothing (it stays open);
 * `name-taken` wrote nothing for a name another profile has (it stays open, the name refused).
 */
export type CreateOutcome = 'ok' | 'stale' | 'failed' | 'name-taken'

// The web panel fills the viewport less its inset below `sm` (dialog.tsx), so web caps it bare.
const PANEL_CLASS = cn('sm:max-w-[400px]', Platform.select({ web: 'max-w-[400px]' }))

function nameFaultOf(name: string, takenNames: readonly string[]): 'empty' | 'taken' | null {
  if (name.trim() === '') return 'empty'
  return takenNames.some((taken) => sameProfileName(taken, name)) ? 'taken' : null
}

/** app-settings.md → Agent profiles: `+ New profile`. Props only; the host mounts it per open. */
export function NewProfileDialog({
  open,
  onOpenChange,
  takenNames,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  takenNames: readonly string[]
  onCreate: (input: NewProfileInput) => Promise<CreateOutcome>
}): ReactElement {
  // react-hook-form 7 keeps method references as values change, so compiled memos can go stale.
  'use no memo'
  const { control, handleSubmit } = useForm<NewProfileForm>({
    defaultValues: { name: '', description: '' },
  })
  const name = useWatch({ control, name: 'name' })
  const [creating, setCreating] = useState(false)
  // Kept, so the refusal shows even when the store couldn't re-read the name that took it.
  const [refusedName, setRefusedName] = useState<string | null>(null)
  const nameRef = useRef<TextInput>(null)

  const fault = nameFaultOf(name, refusedName === null ? takenNames : [...takenNames, refusedName])
  const reason =
    fault === 'empty'
      ? t('settings:profiles.create.nameRequired')
      : fault === 'taken'
        ? t('settings:profiles.create.nameTaken')
        : undefined

  const submit = handleSubmit(async (values) => {
    const trimmed = values.name.trim()
    const description = values.description.trim()
    const outcome = await onCreate({
      name: trimmed,
      ...(description === '' ? {} : { description }),
    })
    setCreating(false)
    if (outcome === 'name-taken') setRefusedName(trimmed)
    if (outcome === 'ok' || outcome === 'stale') onOpenChange(false)
  })

  const create = () => {
    if (fault !== null || creating) return
    setCreating(true)
    void submit()
  }

  // An autoFocus field takes focus before the dialog reads its openers (overlays.md → Close
  // focus), so web focuses it here. Native: autoFocus.
  const focusName = (event: Event) => {
    event.preventDefault()
    nameRef.current?.focus()
  }

  // RN-Web blurs a single-line field after Enter; preventing it keeps focus in the dialog.
  const submitOnEnter = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
    event.preventDefault?.()
    create()
  }

  return (
    <Dialog
      open={open}
      // A running create can't be called back; closing waits (overlays.md → Dialog — Busy).
      onOpenChange={(next) => {
        if (!next && creating) return
        onOpenChange(next)
      }}
    >
      <DialogContent
        className={PANEL_CLASS}
        onOpenAutoFocus={focusName}
        busy={creating}
        closeDisabled={creating}
      >
        <DialogHeader>
          <DialogTitle>{t('settings:profiles.create.title')}</DialogTitle>
          <DialogDescription>{t('settings:profiles.create.intro')}</DialogDescription>
        </DialogHeader>
        <Controller
          control={control}
          name="name"
          render={({ field }) => (
            <FormRow
              label={t('settings:profiles.create.name')}
              required
              stacked
              error={fault === 'taken' ? reason : undefined}
            >
              <Input
                // On native, Input's own ref syncs the text; a passed one would replace it.
                {...(Platform.OS === 'web' ? { ref: nameRef } : null)}
                aria-label={t('settings:profiles.create.name')}
                aria-invalid={fault === 'taken'}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                onKeyPress={submitOnEnter}
                onSubmitEditing={create}
                submitBehavior="submit"
                returnKeyType="done"
                editable={!creating}
                autoFocus={Platform.OS !== 'web'}
              />
            </FormRow>
          )}
        />
        <Controller
          control={control}
          name="description"
          render={({ field }) => (
            <FormRow label={t('settings:profiles.create.description')} stacked>
              <Input
                aria-label={t('settings:profiles.create.description')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                onKeyPress={submitOnEnter}
                onSubmitEditing={create}
                submitBehavior="submit"
                returnKeyType="done"
                editable={!creating}
              />
            </FormRow>
          )}
        />
        <DialogFooter>
          <Button variant="secondary" disabled={creating} onPress={() => onOpenChange(false)}>
            <Text>{t('cancel')}</Text>
          </Button>
          <Button
            variant="primary"
            disabled={fault !== null}
            disabledReason={reason}
            loading={creating}
            onPress={create}
          >
            <Text>{t('settings:profiles.create.confirm')}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
