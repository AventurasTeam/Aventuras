import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { EARTH_GREGORIAN } from '@/lib/calendar'
import type { CharacterState, Entity } from '@/lib/db'
import { t } from '@/lib/i18n'

import { EntityOverview, type OverviewVariant } from './entity-overview'

const DAY = 86_400
const WAIT = { timeout: 3000 }
const LONG =
  'A courier turned fugitive whose route ran through every drowned quarter of Veil’s Hollow, carrying an amulet that should not exist and a grudge that outlived its reasons.'

// Stories fall under the lib public-API rule, so the unit fixtures' makeEntity is out of reach.
function makeEntity(overrides: Partial<Entity> & Pick<Entity, 'id' | 'kind' | 'name'>): Entity {
  return {
    branchId: 'br_1',
    description: null,
    status: 'active',
    retiredReason: null,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: null,
    tags: [],
    keywords: [],
    priority: 0,
    embeddingStale: 1,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

const characterState = (over: Partial<CharacterState> = {}): CharacterState => ({
  visual: {
    physique: 'tall, lean',
    face: 'weathered, a scar across the left cheek',
    hair: 'raven-black',
  },
  // The second trait alone is wider than the 440 px peek: its chip must wrap inside itself.
  traits: [
    'stubborn',
    'former soldier who deserted the Salt-Ash garrison the night the seawall fell to the Syndicate',
    'expert tracker',
    'distrusts authority',
  ],
  drives: ['avenge his father', 'keep Mira safe'],
  current_location_id: 'loc_market',
  equipped_items: ['item_blade'],
  inventory: ['item_amulet', 'item_key'],
  stackables: { gold: 200, silver: 30, rations: 7 },
  faction_id: 'fac_watch',
  lastSeenAt: { entryId: 'e_47', locationId: 'loc_market', worldTime: 1000 },
  ...over,
})

const HOLLOW = makeEntity({
  id: 'loc_hollow',
  kind: 'location',
  name: 'Veil’s Hollow',
  state: { parent_location_id: null },
})
// Wider than the 440 px peek on its own: the link must wrap inside its own box.
const MARKET = makeEntity({
  id: 'loc_market',
  kind: 'location',
  name: 'The Drowned Market of the Nine Leaking Canvases beneath the Salt-Ash Seawall',
  description: 'Stalls under leaking canvas.',
  state: { parent_location_id: 'loc_hollow', condition: 'fire-scarred' },
  tags: ['market'],
})
const KAEL = makeEntity({
  id: 'char_kael',
  kind: 'character',
  name: 'Kaelthorne Windrider of the Salt-Ash Coastline',
  description: LONG,
  injectionMode: 'always',
  state: characterState(),
  tags: ['protagonist', 'courier', 'chapter-2-introduced'],
})
// With Kael's, wider than one 440 px line: the market's character links must wrap onto new lines.
const MIRA = makeEntity({
  id: 'char_mira',
  kind: 'character',
  name: 'Mirabelle Ashgrove, Keeper of the Tidewater Ledgers',
  state: characterState({ faction_id: null }),
})
// The second agenda item alone is wider than the 440 px peek: its chip must wrap inside itself.
const WATCH = makeEntity({
  id: 'fac_watch',
  kind: 'faction',
  name: 'The City Watch',
  state: {
    standing: 'wary allies',
    agenda: [
      'keep the peace',
      'break the Syndicate’s hold on every dock, warehouse and toll-gate along the Salt-Ash seawall',
    ],
  },
})
const KEY = makeEntity({
  id: 'item_key',
  kind: 'item',
  name: 'Old key',
  state: { at_location_id: 'loc_market', condition: 'rusted' },
})
const SPARSE = makeEntity({
  id: 'char_sage',
  kind: 'character',
  name: 'The Ashen Sage',
  status: 'retired',
  retiredReason: 'killed by Vorne',
  state: characterState({
    visual: {},
    traits: [],
    drives: [],
    current_location_id: null,
    faction_id: null,
    equipped_items: [],
    inventory: [],
    stackables: undefined,
    lastSeenAt: null,
  }),
})
// Known to exist, not where (data-model.md → LocationState shape), and a place inside it.
const VARN = makeEntity({
  id: 'loc_varn',
  kind: 'location',
  name: 'Varn',
  state: { parent_location_id: null, unplaced: true },
})
const VARN_DOCKS = makeEntity({
  id: 'loc_varn_docks',
  kind: 'location',
  name: 'The Varn Docks',
  state: { parent_location_id: 'loc_varn' },
})
// A stored parent naming no row reads as unplaced (data-model.md → LocationState shape).
const ORPHAN = makeEntity({
  id: 'loc_orphan',
  kind: 'location',
  name: 'Gone Annex',
  state: { parent_location_id: 'loc_gone' },
})
const ORPHAN_CELLAR = makeEntity({
  id: 'loc_orphan_cellar',
  kind: 'location',
  name: 'The Annex Cellar',
  state: { parent_location_id: 'loc_orphan' },
})
const ENTITIES = [
  HOLLOW,
  MARKET,
  KAEL,
  MIRA,
  WATCH,
  KEY,
  SPARSE,
  VARN,
  VARN_DOCKS,
  ORPHAN,
  ORPHAN_CELLAR,
]
const ROAMER = makeEntity({
  id: 'char_roamer',
  kind: 'character',
  name: 'Tamsin',
  state: characterState({ current_location_id: null }),
})

type HarnessProps = {
  entity: Entity
  variant: OverviewVariant
  width: number
  onRegionPress: (tab: string) => void
}

function Harness({ entity, variant, width, onRegionPress }: HarnessProps) {
  return (
    <View style={{ width, maxWidth: '100%' }} className="border border-border p-4">
      <EntityOverview
        entity={entity}
        entities={ENTITIES}
        worldTime={1000 + 2 * DAY}
        calendar={EARTH_GREGORIAN}
        variant={variant}
        onRegionPress={onRegionPress}
      />
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'World/EntityOverview',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { entity: KAEL, variant: 'panel', width: 860, onRegionPress: fn() },
}
export default meta
type Story = StoryObj<typeof Harness>

function rect(testId: string): DOMRect {
  return screen.getByTestId(testId).getBoundingClientRect()
}

// Where the text draws, not its element's box: a Text can fill a taller parent.
function glyphs(el: Element): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(el)
  return range.getBoundingClientRect()
}

async function expectCompactPortrait() {
  const portrait = rect('overview-portrait')
  await expect(portrait.width).toBe(96)
  await expect(portrait.top).toBeGreaterThanOrEqual(rect('overview-description').bottom)
}

/** RN-Web drops `accessibilityHint`, so a button's name is its aria-label or its text. */
function buttonNames(): string[] {
  const root = screen.getByTestId('entity-overview')
  return Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"]')).map(
    (el) => el.getAttribute('aria-label') ?? el.textContent ?? '',
  )
}

// Entity links live in Connections; an Overview region is one target that opens its edit tab.
async function expectNoLinks() {
  await expect(within(screen.getByTestId('entity-overview')).queryAllByRole('link')).toEqual([])
}

const CHARACTER_REGIONS = [
  'overview-status',
  'overview-description',
  'overview-visual',
  'overview-traits',
  'overview-drives',
  'overview-in',
  'overview-with',
  'overview-carrying',
  'overview-tags',
  'overview-portrait',
]

export const CharacterPanel: Story = {
  play: async () => {
    for (const id of CHARACTER_REGIONS)
      await expect(await screen.findByTestId(id, {}, WAIT)).toBeVisible()
    const chip = screen.getByText('Always injected')
    await expect(chip).toBeVisible()
    await expect(getComputedStyle(chip).textTransform).toBe('uppercase')
    await expect(screen.getByText('last seen 2 days ago', { exact: false })).toBeVisible()
    await expect(screen.getByText('+1')).toBeVisible()
    await expect(within(screen.getByTestId('overview-in')).getByText(MARKET.name)).toBeVisible()
    const portrait = rect('overview-portrait')
    await expect(portrait.width).toBe(220)
    await expect(portrait.left).toBeGreaterThanOrEqual(rect('overview-description').right)
  },
}

/** Regions land their edit tabs; a name is part of its region, not a link. */
export const CharacterRegionRouting: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByTestId('overview-visual', {}, WAIT))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('identity')
    await userEvent.click(screen.getByTestId('overview-carrying'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('carrying')
    await userEvent.click(screen.getByText(MARKET.name))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
    await userEvent.click(screen.getByTestId('overview-with'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
    await userEvent.click(screen.getByTestId('overview-status'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('settings')
    await expect(args.onRegionPress).toHaveBeenCalledTimes(5)
    await expectNoLinks()
  },
}

export const LocationRegionRouting: Story = {
  args: { entity: MARKET },
  play: async ({ args }) => {
    await expect(await screen.findByText('Characters here (2)', {}, WAIT)).toBeVisible()
    await userEvent.click(screen.getByTestId('overview-condition'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('identity')
    await userEvent.click(screen.getByText('Veil’s Hollow'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
    await userEvent.click(within(screen.getByTestId('overview-items-here')).getByText('Old key'))
    await expect(args.onRegionPress).toHaveBeenCalledTimes(3)
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
    await expectNoLinks()
    // The market's chain ends at a top-level place, so it ends in no `Location unknown`.
    await expect(
      within(screen.getByTestId('overview-part-of')).queryByText(/Location unknown/),
    ).toBeNull()
  },
}

/** world.md → Location Overview: a top-level place has no parent chain. */
export const LocationTopLevelHasNoChain: Story = {
  args: { entity: HOLLOW },
  play: async () => {
    await expect(await screen.findByTestId('overview-condition', {}, WAIT)).toBeVisible()
    await expect(screen.queryByTestId('overview-part-of')).toBeNull()
    await expect(screen.queryByText('Part of')).toBeNull()
  },
}

/** world.md → Overview: an unplaced place reads `Location unknown` where its chain would be. */
export const LocationUnplaced: Story = {
  args: { entity: VARN },
  play: async ({ args }) => {
    const region = await screen.findByTestId('overview-part-of', {}, WAIT)
    await expect(within(region).getByText('Location unknown')).toBeVisible()
    await expect(within(region).queryByText('— not yet described —')).toBeNull()
    await userEvent.click(region)
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
  },
}

/** data-model.md → LocationState shape: a stored parent naming no place reads as unplaced. */
export const LocationParentGoneReadsUnknown: Story = {
  args: { entity: ORPHAN },
  play: async () => {
    const region = await screen.findByTestId('overview-part-of', {}, WAIT)
    await expect(within(region).getByText('Location unknown')).toBeVisible()
    await expect(within(region).queryByText('— not yet described —')).toBeNull()
  },
}

/** A place inside one whose parent is gone: its chain ends in `Location unknown`. */
export const LocationChainEndsAtGoneParent: Story = {
  args: { entity: ORPHAN_CELLAR },
  play: async () => {
    const region = await screen.findByTestId('overview-part-of', {}, WAIT)
    await expect(within(region).getByText('Gone Annex')).toBeVisible()
    await expect(within(region).getByText(/Location unknown/)).toBeVisible()
  },
}

/** A place inside an unplaced one: its chain ends in `Location unknown`. */
export const LocationChainEndsUnknown: Story = {
  args: { entity: VARN_DOCKS },
  play: async () => {
    const region = await screen.findByTestId('overview-part-of', {}, WAIT)
    await expect(within(region).getByText('Varn')).toBeVisible()
    await expect(within(region).getByText(/Location unknown/)).toBeVisible()
  },
}

/** Held by Kael and at the market: both facts show (decision — show, don't cascade). */
export const ItemHeldAndPlaced: Story = {
  args: { entity: KEY },
  play: async ({ args }) => {
    await expect(await screen.findByTestId('overview-held-by', {}, WAIT)).toBeVisible()
    await expect(screen.getByTestId('overview-position')).toBeVisible()
    await userEvent.click(screen.getByTestId('overview-position'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
  },
}

export const FactionRegionRouting: Story = {
  args: { entity: WATCH },
  play: async ({ args }) => {
    await expect(await screen.findByText('Members (1)', {}, WAIT)).toBeVisible()
    await userEvent.click(screen.getByTestId('overview-agenda'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('identity')
    await userEvent.click(screen.getByTestId('overview-members'))
    await expect(args.onRegionPress).toHaveBeenLastCalledWith('connections')
  },
}

/** Empty regions show the placeholder with an add link; retired shows its reason inline. */
export const SparseRetired: Story = {
  args: { entity: SPARSE },
  play: async () => {
    await expect(await screen.findByText('— killed by Vorne', {}, WAIT)).toBeVisible()
    await expect(screen.getAllByText('— not yet described —')).toHaveLength(8)
    const add = getComputedStyle(screen.getAllByText(t('world:overview.add'))[0]!)
    // default-light's --fg-primary.
    await expect(add.color).toBe('rgb(10, 10, 10)')
    await expect(add.textDecorationLine).toBe('underline')
    await expect(screen.queryByText('Always injected')).not.toBeInTheDocument()
    const names = buttonNames()
    await expect(names.length).toBeGreaterThan(0)
    await expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([])
  },
}

/** No current location: the In region still carries "last seen" from `lastSeenAt`. */
export const LastSeenWithoutLocation: Story = {
  args: { entity: ROAMER },
  play: async () => {
    const region = await screen.findByTestId('overview-in', {}, WAIT)
    await expect(within(region).getByText('— not yet described —')).toBeVisible()
    await expect(within(region).getByText('last seen 2 days ago')).toBeVisible()
  },
}

/** The phone tier reflows the panel variant: the portrait drops below the prose at md. */
export const PhoneReflow: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    await screen.findByTestId('entity-overview', {}, WAIT)
    // useTier follows the viewport async (lessons-learned/storybook-viewport-usetier-async.md).
    await waitFor(() => expectCompactPortrait(), WAIT)
    // touch.md → Touch-target floor, on the region as a whole: the name sits right under its label.
    await expect(rect('overview-in').height).toBeGreaterThanOrEqual(44)
    const inRegion = within(screen.getByTestId('overview-in'))
    const labelBottom = glyphs(inRegion.getByText('In')).bottom
    const nameTop = glyphs(inRegion.getByText(MARKET.name)).top
    await expect(nameTop - labelBottom).toBeLessThanOrEqual(8)
    // The status chips center in their floored box instead of packing at its top.
    const status = rect('overview-status')
    const chip = within(screen.getByTestId('overview-status')).getByText('active')
    const chipBox = chip.getBoundingClientRect()
    await expect(status.height).toBeGreaterThanOrEqual(44)
    await expect(
      Math.abs(chipBox.top + chipBox.height / 2 - (status.top + status.height / 2)),
    ).toBeLessThanOrEqual(1)
  },
}

/** world.md → Overview: peek drawer at 440 px — every region renders, no horizontal overflow. */
export const PeekAt440: Story = {
  args: { variant: 'peek', width: 440 },
  play: async () => {
    for (const id of CHARACTER_REGIONS)
      await expect(await screen.findByTestId(id, {}, WAIT)).toBeVisible()
    const root = screen.getByTestId('entity-overview')
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth)
    await expectCompactPortrait()
  },
}

export const LocationPeekAt440: Story = {
  args: { entity: MARKET, variant: 'peek', width: 440 },
  play: async () => {
    const root = await screen.findByTestId('entity-overview', {}, WAIT)
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth)
  },
}

/** Held by two long-named characters and placed at the long-named market. */
export const ItemPeekAt440: Story = {
  args: { entity: KEY, variant: 'peek', width: 440 },
  play: async () => {
    await expect(await screen.findByTestId('overview-held-by', {}, WAIT)).toBeVisible()
    await expect(
      within(screen.getByTestId('overview-position')).getByText(MARKET.name),
    ).toBeVisible()
    await expectNoLinks()
    const root = screen.getByTestId('entity-overview')
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth)
  },
}

export const FactionPeekAt440: Story = {
  args: { entity: WATCH, variant: 'peek', width: 440 },
  play: async () => {
    await expect(await screen.findByTestId('overview-agenda', {}, WAIT)).toBeVisible()
    await expect(within(screen.getByTestId('overview-members')).getByText(KAEL.name)).toBeVisible()
    const root = screen.getByTestId('entity-overview')
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth)
  },
}
