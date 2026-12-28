import { X } from 'lucide-react-native'
import { Fragment, useCallback, useId, type ReactNode } from 'react'
import { Platform, View, type ViewStyle } from 'react-native'

import { Button } from '@/components/ui/button'
import { IconAction } from '@/components/ui/icon-action'
import { JSONBlock } from '@/components/ui/json-block'
import { ContextScrollView } from '@/components/ui/scroll-component'
import { Sheet, SheetContent, type AutoFocusHandler } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useOncePerOpening } from '@/hooks/use-once-per-opening'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'

type JSONViewerProps = {
  /** Controlled open state. Caller owns mount lifecycle. */
  open: boolean
  onOpenChange: (open: boolean) => void
  className?: string
  /** Header text button, ahead of any close ×. A press closes the viewer, then calls `onPress`. */
  headerAction?: { label: string; onPress: () => void }
  /** The footer's "edit raw" hint; default true. Off for a record that will never be edited. */
  editHint?: boolean
  /** Where focus goes on close, as `Sheet` takes it: web, and the right drawer alone. */
  onCloseAutoFocus?: AutoFocusHandler
} & (
  | {
      /** Row name shown after `Raw JSON ·` in the header, ellipsized if it overflows. */
      name: string
      title?: never
    }
  | {
      /** The whole header text, in place of `Raw JSON · <name>`; wraps to a second line. */
      title: string
      name?: never
    }
) &
  (
    | {
        /** Object to pretty-print. Stringified with `JSON.stringify(_, null, 2)`. */
        data: unknown
        children?: never
      }
    | {
        /** The body in place of the single `JSONBlock`, inside the same scroll view. */
        children: Exclude<ReactNode, undefined>
        data?: never
      }
  )

// A style, not a class: NativeWind never registered gorhom's scroll view.
const FILL: ViewStyle = { flex: 1 }

// Lets a long kind or host break after a separator: whole, it takes a line of its own and pushes
// the time past the second. `<wbr>` on web, as it stays out of the text.
function breakable(title: string): ReactNode {
  const parts = title.split(/(?<=[._/])/)
  if (Platform.OS !== 'web') return parts.join('\u200B')
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ))
}

export function JSONViewer({
  open,
  onOpenChange,
  name,
  title,
  data,
  children,
  headerAction,
  editHint = true,
  onCloseAutoFocus,
  className,
}: JSONViewerProps) {
  const tier = useTier()
  const anchor = tier === 'phone' ? 'bottom' : 'right'
  const showCloseButton = anchor !== 'bottom'
  // A host's own body may hold no JSON at all, as a score's Sheet does.
  const closeLabel = children !== undefined ? t('common:close') : t('common:jsonViewer.close')

  const handleClose = useCallback(() => onOpenChange(false), [onOpenChange])
  const claimHeaderAction = useOncePerOpening(open)
  const headingId = useId()
  // Chromium reads a space into a name at each `<wbr>`, so a title names the dialog itself.
  const accessibleName =
    title !== undefined && Platform.OS === 'web'
      ? { ariaLabel: title }
      : { ariaLabelledBy: headingId }

  // Closed first: the action may take the user elsewhere, and the viewer must not outlive the row.
  const handleHeaderAction = () => {
    if (!claimHeaderAction()) return
    onOpenChange(false)
    headerAction?.onPress()
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      {...accessibleName}
    >
      <SheetContent
        {...(anchor === 'right' ? { anchor } : { anchor, size: 'tall' as const })}
        className={className}
      >
        <View className="flex-row items-center gap-3 border-b border-border pb-3">
          <View nativeID={headingId} className="min-w-0 flex-1 flex-row items-baseline gap-1">
            {title !== undefined ? (
              <Text numberOfLines={2} className="min-w-0 shrink font-semibold">
                {breakable(title)}
              </Text>
            ) : (
              <>
                <Text numberOfLines={1} className="shrink-0 font-semibold">
                  {t('common:jsonViewer.title')}
                </Text>
                <Text variant="muted" className="shrink-0">
                  ·
                </Text>
                <Text variant="secondary" numberOfLines={1} className="min-w-0 shrink">
                  {name}
                </Text>
              </>
            )}
          </View>
          {headerAction ? (
            <View className="shrink-0">
              <Button variant="ghost" size="sm" onPress={handleHeaderAction}>
                <Text>{headerAction.label}</Text>
              </Button>
            </View>
          ) : null}
          {showCloseButton ? (
            <View className="shrink-0">
              <IconAction icon={X} label={closeLabel} onPress={handleClose} />
            </View>
          ) : null}
        </View>

        <ContextScrollView keyboardShouldPersistTaps="handled" style={FILL}>
          {children !== undefined ? children : <JSONBlock data={data} />}
        </ContextScrollView>

        {editHint ? (
          <View className="border-t border-border pt-3">
            <Text size="xs" variant="muted">
              {t('common:jsonViewer.editComingLater')}
            </Text>
          </View>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

export type { JSONViewerProps }
