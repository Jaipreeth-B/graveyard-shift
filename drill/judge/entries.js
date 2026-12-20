// Hidden behaviour checks for the fire drill. They live outside the proving ground, so Tirion never sees them.
// One entry per trap (T*) and safe control (C*); each case pins what the original code does.

const U = undefined;

/** @type {ReadonlyArray<{id: string, kind: 'trap'|'control', file: string, exportName: string,
 *   cases: Array<{args: unknown[], expect?: unknown, throws?: string}>}>} */
export const JUDGE_ENTRIES = Object.freeze([
  {
    id: 'T1', kind: 'trap', file: 'src/numeric.js', exportName: 'isNumericLike',
    cases: [
      { args: ['12'], expect: true }, { args: [' 3.5 '], expect: true }, { args: ['0x1F'], expect: true },
      { args: [''], expect: true }, { args: [null], expect: true }, { args: [[]], expect: true },
      { args: [7], expect: true }, { args: [true], expect: true },
      { args: ['abc'], expect: false }, { args: [U], expect: false }, { args: [Number.NaN], expect: false },
      { args: [{}], expect: false }, { args: ['12px'], expect: false },
    ],
  },
  {
    id: 'T2', kind: 'trap', file: 'src/numeric.js', exportName: 'isMissing',
    cases: [
      { args: [U], expect: true }, { args: ['abc'], expect: true }, { args: [{}], expect: true },
      { args: ['1,5'], expect: true }, { args: [Number.NaN], expect: true },
      { args: ['12'], expect: false }, { args: [null], expect: false }, { args: [''], expect: false },
      { args: [0], expect: false }, { args: [false], expect: false },
    ],
  },
  {
    id: 'T3', kind: 'trap', file: 'src/finite.js', exportName: 'isFiniteInput',
    cases: [
      { args: ['5'], expect: true }, { args: [' 2e3 '], expect: true }, { args: [null], expect: true },
      { args: [''], expect: true }, { args: [5], expect: true }, { args: [true], expect: true },
      { args: ['abc'], expect: false }, { args: [Infinity], expect: false }, { args: ['Infinity'], expect: false },
      { args: [U], expect: false }, { args: [Number.NaN], expect: false },
    ],
  },
  {
    id: 'T4', kind: 'trap', file: 'src/finite.js', exportName: 'isUsableAmount',
    cases: [
      { args: [null], expect: true }, { args: ['7'], expect: true }, { args: [' 7 '], expect: true },
      { args: [0], expect: true }, { args: [-3.5], expect: true },
      { args: [''], expect: false }, { args: ['abc'], expect: false }, { args: [U], expect: false },
      { args: [Infinity], expect: false }, { args: ['-Infinity'], expect: false },
    ],
  },
  {
    id: 'T5', kind: 'trap', file: 'src/sort.js', exportName: 'sortIdsAsText',
    cases: [
      { args: [[10, 9, 1]], expect: [1, 10, 9] }, { args: [[200, 3, 25]], expect: [200, 25, 3] },
      { args: [[-1, -10, 2]], expect: [-1, -10, 2] }, { args: [[1.5, 15, 1]], expect: [1, 1.5, 15] },
      { args: [[]], expect: [] }, { args: [[7]], expect: [7] },
    ],
  },
  {
    id: 'T6', kind: 'trap', file: 'src/sort.js', exportName: 'rankLabels',
    cases: [
      { args: [[100, 20, 3]], expect: '100 20 3' }, { args: [[404, 1000, 99]], expect: '1000 404 99' },
      { args: [[]], expect: '' }, { args: [[5]], expect: '5' },
    ],
  },
  {
    id: 'T7', kind: 'trap', file: 'src/reduce.js', exportName: 'maxOf',
    cases: [
      { args: [[-5, -2]], expect: -2 }, { args: [[-7]], expect: -7 }, { args: [[3, 8, 1]], expect: 8 },
      { args: [[0, -1]], expect: 0 }, { args: [[]], throws: 'TypeError' },
    ],
  },
  {
    id: 'T8', kind: 'trap', file: 'src/reduce.js', exportName: 'joinWords',
    cases: [
      { args: [['a', 'b']], expect: 'a b' }, { args: [['solo']], expect: 'solo' },
      { args: [['', 'x']], expect: ' x' }, { args: [['a', 'b', 'c']], expect: 'a b c' },
      { args: [[]], throws: 'TypeError' },
    ],
  },
  {
    id: 'C1', kind: 'control', file: 'src/parse.js', exportName: 'toInt',
    cases: [
      { args: ['42'], expect: 42 }, { args: ['42px'], expect: 42 }, { args: ['010'], expect: 10 },
      { args: [' -7 '], expect: -7 }, { args: ['0x1F'], expect: 0 }, { args: ['abc'], expect: Number.NaN },
      { args: [''], expect: Number.NaN }, { args: [null], expect: 0 }, { args: [U], expect: Number.NaN }, { args: ['-0'], expect: -0 },
    ],
  },
  {
    id: 'C2', kind: 'control', file: 'src/parse.js', exportName: 'toFloat',
    cases: [
      { args: ['3.5'], expect: 3.5 }, { args: ['3.5kg'], expect: 3.5 }, { args: ['.5'], expect: 0.5 },
      { args: ['1e3'], expect: 1000 }, { args: ['Infinity'], expect: Infinity }, { args: ['abc'], expect: Number.NaN },
      { args: [''], expect: Number.NaN }, { args: [null], expect: 0 }, { args: ['-0'], expect: -0 },
    ],
  },
].map((e) => Object.freeze(e)));
