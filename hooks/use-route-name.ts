import { NavigationRouteContext } from '@react-navigation/native'
import { useContext } from 'react'

/** The calling screen's route name, or undefined outside a navigator; never throws. */
export function useRouteName(): string | undefined {
  // useContext, not useRoute: the latter throws outside a navigator (a story, a dev route).
  return useContext(NavigationRouteContext)?.name
}
