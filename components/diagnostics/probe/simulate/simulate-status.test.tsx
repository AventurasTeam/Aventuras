// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { SimulateStatus } from './simulate-status'

const region = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))

// What Android is handed: on web neither prop below reaches the page.
vi.mock('react-native', () => ({
  View: ({ children, ...props }: { children?: ReactNode; role?: string }) => {
    if (props.role === 'status') region.props = props
    return <div>{children}</div>
  },
}))
vi.mock('./diff-line', () => ({ DiffLine: () => null, spokenDiff: () => '' }))
vi.mock('../probe-notice', () => ({ ProbeNotice: () => null }))
vi.mock('../unreadable-capture', () => ({ UnreadableCapture: () => null }))

afterEach(cleanup)

it('keeps its node on Android while it says nothing, and is no blank stop there', () => {
  const { rerender } = render(<SimulateStatus says={null} />)
  expect(region.props).toMatchObject({ collapsable: false, accessible: false, 'aria-label': '' })

  rerender(<SimulateStatus says={{ kind: 'damaged' }} />)
  expect(region.props).toMatchObject({
    collapsable: false,
    accessible: true,
    'aria-label': 'Unreadable: this capture is damaged',
  })
})
