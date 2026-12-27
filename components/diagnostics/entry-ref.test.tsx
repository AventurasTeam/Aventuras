// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EntryRef } from './entry-ref'

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
// A mark that shows: the real slack is empty off Android.
vi.mock('@/components/ui/android-label-slack', () => ({ LABEL_SLACK: '~' }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))

afterEach(cleanup)

describe("an entry label's Android slack", () => {
  // Without it Android can wrap the last word out of view: a link's arrow, a plain text's number.
  it('ends the link', () => {
    render(<EntryRef label="entry #47" open={() => {}} />)

    expect(screen.getByRole('link').textContent).toBe('entry #47 →~')
  })

  it('ends the plain text', () => {
    const { container } = render(<EntryRef label="entry #47" open={null} />)

    expect(container.textContent).toBe('entry #47~')
  })
})
