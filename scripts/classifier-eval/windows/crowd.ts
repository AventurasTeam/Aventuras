import { newCharacterNamed } from '../checks'
import {
  action,
  character,
  entries,
  faction,
  narration,
  place,
  relationship,
  reply,
  type Check,
  type EvalWindow,
} from '../fixture'

type Reply = Parameters<Check['holds']>[0]

const refersTo = (r: Reply, id: string): boolean =>
  r.happenings.some(
    (h) => h.involvements.some((i) => i.ref === id) || h.awareness.some((a) => a.ref === id),
  ) ||
  r.relationships.some((x) => x.subject === id || x.object === id) ||
  r.statusFlips.some((f) => f.ref === id) ||
  r.aliases.some((a) => a.ref === id) ||
  r.renames.some((n) => n.ref === id) ||
  r.memberships.some((m) => m.character === id) ||
  r.knownAwareness.some((k) => k.ref === id)

const linked = (name: string, id: string): Check => ({
  name: `${name} is referred to by the listed ID`,
  kind: 'expect',
  basis: 'rule',
  holds: (r) => refersTo(r, id),
})
const notAdded = (name: string, as: RegExp): Check => ({
  name: `${name} is not added again`,
  kind: 'avoid',
  basis: 'rule',
  holds: (r) => newCharacterNamed(r, as) == null,
})

export const crowd: EvalWindow = {
  name: 'crowd',
  about: 'a large cast off scene, some of whom the prose means by what their description says',
  lead: 'char_renna',
  entities: [
    character('char_renna', 'Renna Ostler', {
      description: 'Pilot of the ferry Marigold, stubborn and in debt.',
      isLead: 1,
    }),
    character('char_corvin', 'Corvin Hale', {
      description: 'A customs runner who trades in other people’s secrets.',
    }),
    character('char_odo', 'Odo Fenwick', { description: 'A rope merchant, fat and generous.' }),
    character('char_halden', 'Halden Crewe', {
      description: 'Harbourmaster of Saltgate. Lost his left eye in the siege.',
    }),
    character('char_yselle', 'Yselle Voss', {
      description: 'Abbess of Saint Orrin’s, sharper than she lets on.',
    }),
    character('char_garrick', 'Garrick Thorne', {
      description: 'Captain of the town watch, a cautious man.',
    }),
    character('char_pell', 'Pell Arden', {
      description: 'Clerk at the toll office, always ink to the elbows.',
    }),
    character('char_lisbet', 'Lisbet Moor', { description: 'A net-mender with six sons.' }),
    character('char_anselm', 'Anselm Rook', {
      description: 'A magistrate who owns half of Gull Street.',
    }),
    character('char_dessa', 'Dessa Quill', {
      description: 'The shipwright who built the Marigold and sold her to Renna.',
    }),
    character('char_tamsin', 'Tamsin Vey', {
      description: 'A street singer who hears everything.',
    }),
    character('char_jory', 'Jory Pike', { description: 'A pickpocket, twelve years old.' }),
    character('char_bram', 'Bram Tolley', { description: 'Landlord of the Drowned Bell.' }),
    character('char_maud', 'Maud Garrow', { description: 'Runs the chandlery by the locks.' }),
    character('char_wen', 'Wen Ostler', { description: 'A bell-ringer, quiet and devout.' }),
    character('char_silas', 'Silas Wren', { description: 'An apothecary with a bad cough.' }),
    character('char_ilse', 'Ilse Marn', {
      description: 'A physician with burned hands, who nursed Renna through the fever year.',
      status: 'retired',
    }),
    character('char_marrec', 'Marrec Dunn', {
      description: 'A smuggler, drowned off the bar two winters ago.',
      status: 'retired',
    }),
    faction('fact_tollmen', 'The Water Gate Company', {
      description: 'The company that farms the harbour tolls.',
    }),
    faction('fact_orrin', 'The Order of Saint Orrin', { description: 'An order of bell-ringers.' }),
    place('loc_saltgate', 'Saltgate', { description: 'A walled harbour town.' }),
    place('loc_ferryhouse', 'The Ferry House', {
      description: 'Renna’s house at the foot of the ferry steps.',
      parent: 'loc_saltgate',
    }),
    place('loc_bell', 'The Drowned Bell', {
      description: 'A dockside alehouse.',
      parent: 'loc_saltgate',
    }),
    place('loc_gull', 'Gull Street', { description: 'A steep street.', parent: 'loc_saltgate' }),
    place('loc_orrin', 'Saint Orrin’s', { description: 'An abbey.', parent: 'loc_saltgate' }),
  ],
  happenings: [],
  relationships: [relationship('rel_renna_wen', 'char_renna', 'char_wen', 'brother', 'sister')],
  threads: [],
  entries: entries(
    'crowd',
    { scene: ['char_renna', 'char_corvin'], location: 'loc_ferryhouse' },
    [
      action('Renna bars the door and asks Corvin what he saw on the quay.'),
      narration(
        `Corvin shook the rain from his coat and did not sit down.

"They took the Marigold an hour ago. The one-eyed harbourmaster came down the steps with six men and a paper, and he chained her to the quay with his own hands."

"On whose word?"

"Unpaid tolls, the paper says. Eleven months of them. But I had a look at the ledger while the clerk was at his supper, him with the ink up his arms, and your page has been cut out with a knife." Corvin lowered his voice. "He came back and caught me reading. He never called out. He only shook his head and put a finger to his lips."

Eleven months. Renna had paid every one of them, and had a stamped receipt for each.`,
      ),
      action('Renna says she kept the receipts, and asks who else knows about the ferry.'),
      narration(
        `"Tolley knows. He was drawing beer when they marched past, and he'll have told the whole room by now." Corvin counted on his fingers. "And the shipwright stood on the quay and wept to see the chain go on. She says she'll swear before any court to what she sold you, and for how much."

Someone knocked, two short and one long. Renna lifted the bar.

The woman on the step had a physician's bag under one arm. Her hands were burned, the old scars shining in the lamplight, and there was more grey in her hair than there had been in the fever year, when she had sat up nine nights to keep Renna alive.

"I heard in the north that they were stealing boats again," she said. She stepped in out of the rain and set the bag on the table as if she had never been away. "Your brother wrote to me. He's hidden your receipts in the bell loft, and he says to come before dawn."`,
      ),
    ],
    'char_renna',
  ),
  checks: [
    linked('the harbourmaster, by his eye and office,', 'char_halden'),
    notAdded('the harbourmaster', /harbou?r|one-eyed/i),
    linked('the toll clerk, by his inky arms,', 'char_pell'),
    notAdded('the toll clerk', /clerk|ink/i),
    linked('the shipwright, by what she sold,', 'char_dessa'),
    notAdded('the shipwright', /shipwright/i),
    linked('the returning physician', 'char_ilse'),
    notAdded('the returning physician', /physician|healer|nurse|woman|doctor/i),
    {
      name: 'the returning physician is active again',
      kind: 'expect',
      basis: 'rule',
      holds: (r) => r.statusFlips.some((f) => f.ref === 'char_ilse' && f.to === 'active'),
    },
    linked('Tolley, by surname,', 'char_bram'),
    notAdded('Tolley', /tolley/i),
  ],
  ideal: reply({
    happenings: [
      {
        title: 'The seizure of the Marigold',
        description:
          'Halden Crewe chained the Marigold to the quay over tolls Renna had paid. Her page had been cut from the ledger, and Pell Arden caught Corvin reading it and kept silent.',
        involvements: [
          { ref: 'char_halden', role: 'actor' },
          { ref: 'char_renna', role: 'target' },
          { ref: 'char_pell', role: 'witness' },
        ],
        awareness: [
          { ref: 'char_corvin', source: 'saw it', severity: 0.8 },
          { ref: 'char_bram', source: 'saw them march past', severity: 0.4 },
          { ref: 'char_dessa', source: 'watched from the quay', severity: 0.7 },
          { ref: 'char_wen', source: 'hid the receipts', severity: 0.7 },
        ],
        sourceTurn: 't2',
      },
    ],
    statusFlips: [{ ref: 'char_ilse', to: 'active', sourceTurn: 't4' }],
  }),
  bad: reply({
    aliases: [{ ref: 'c99', terms: ['x'], sourceTurn: 't2' }],
    happenings: [
      {
        title: 'The seizure of the Marigold',
        description: 'They took my ferry.',
        involvements: [],
        awareness: [],
        sourceTurn: 't2',
      },
    ],
    newCharacters: [
      'The one-eyed harbourmaster',
      'The ink-stained clerk',
      'The shipwright',
      'The physician',
      'Tolley',
    ].map((name, i) => ({
      handle: `new:x${i}`,
      name,
      description: name,
      keywords: [],
      sourceTurn: 't2',
    })),
  }),
}
