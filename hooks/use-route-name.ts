import { NavigationRouteContext } from '@react-navigation/native'
import { useContext } from 'react'

import type { RouteParam } from '@/lib/route-param'

/** The calling screen's route name, or undefined outside a navigator; never throws. */
export function useRouteName(): string | undefined {
  // useContext, not useRoute: the latter throws outside a navigator (a story, a dev route).
  return useContext(NavigationRouteContext)?.name
}

/** The calling screen's route params, or undefined outside a navigator or with none; never throws. */
export function useRouteParams(): Readonly<Record<string, RouteParam>> | undefined {
  return useContext(NavigationRouteContext)?.params as
    | Readonly<Record<string, RouteParam>>
    | undefined
}
