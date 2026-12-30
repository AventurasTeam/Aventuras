import { Platform, Pressable, View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

import { ListRow, type ListRowProps } from './list-row'

type CollisionListRowProps = {
  row: ListRowProps
  collision: { otherName: string; onJumpToOther: () => void } & (
    | { onResolve: () => void; resolveDisabledReason?: never }
    | {
        onResolve?: never
        /** Keeps Resolve visible but inert; the reason is its tooltip and a11y hint. */
        resolveDisabledReason: string
      }
  )
}

export function CollisionListRow({ row, collision }: CollisionListRowProps) {
  const disabledReason = collision.resolveDisabledReason
  return (
    <View>
      <ListRow {...row} />
      <View
        role="group"
        accessibilityLabel={t('collisionRow.warning')}
        className="relative flex-row items-center gap-3 overflow-hidden px-row-x-md py-row-y-sm"
      >
        <View
          aria-hidden
          style={POINTER_EVENTS_NONE}
          className="absolute inset-0 bg-warning opacity-[.12]"
        />
        <View
          aria-hidden
          style={POINTER_EVENTS_NONE}
          className="absolute bottom-0 left-0 top-0 w-[3px] bg-warning-mark"
        />
        <Pressable
          onPress={collision.onJumpToOther}
          accessibilityRole="link"
          {...webEnterProps(collision.onJumpToOther)}
          className={cn('shrink', Platform.select({ web: 'cursor-pointer' }))}
        >
          <Text size="sm" className="underline">
            {t('collisionRow.collidesWith', { name: collision.otherName })}
          </Text>
        </Pressable>
        <View className="ml-auto">
          <Button
            variant="secondary"
            onPress={collision.onResolve}
            disabled={disabledReason != null}
            disabledReason={disabledReason}
          >
            <Text>{t('collisionRow.resolve')}</Text>
          </Button>
        </View>
      </View>
    </View>
  )
}

export type { CollisionListRowProps }
