import { expect, test } from 'claude-code/testing'
import type { Input, Ports } from '../hooks/core/ports'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addRuling, loadRulings, recordRulings } from '../hooks/core/rulings'
import type { Profile } from '../hooks/core/types'
import { parse } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { laneStateText } from './support/records'

const PROJECT: Project = {
  product: '/product',
  gitDir: '/product/.git',
  branch: 'main',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }

const PREP = '/product/pipeline/preps/batch-15'
const ROWS = `${PREP}/notes/delegated-rows.yaml`
const ENTRIES = `${PREP}/notes/delegated-rulings.md`
const RULINGS = `${PREP}/rulings.yaml`

const QF3 =
  '- {id: "QF3", question: "the audit row of a sweep that deletes nothing", ruling: "The sweep writes its row with ' +
  'the count 0.", lands: "The service lane, the task SF2.", reason: "Every quiet night reads as a missed run.", ' +
  'eye: "The audit page lists a row for every night."}\n'
/** The line of QF3 in the section For the owner's eye. */
const QF3_EYE = '- QF3: The audit page lists a row for every night.\n'
const QF4 =
  '- {id: "QF4", question: "two sweeps in one night", ruling: "As built.", lands: "No change, closes as a record.", ' +
  'reason: "The lock of the scheduler covers a second start."}\n'
const QF4_RULING = {
  id: 'P-002',
  at: '2026-11-17T08:00Z',
  by: 'controller',
  text: 'QF4 (two sweeps in one night): As built. No change, closes as a record.',
  reason: 'The lock of the scheduler covers a second start.',
}
const QA2 =
  '- {id: "QA2", question: "the format of the export", ruling: "CSV.", lands: "The API lane.", reason: "The ' +
  'console reads CSV.", escalate: "The format of the export is a decision of the product."}\n'

/** The prep batch-15 at 08:00 with no rulings on record. */
function batch15(): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: rule\nscope: []\nlanes: []\n')
  return world
}

/**
 * The entries file of a delegated read with one entry for each id of `ids`, the section Escalated `escalated` and the
 * section For the owner's eye `eye`.
 */
function entriesOf(ids: readonly string[], escalated = 'none\n', eye = 'none\n'): string {
  const entries = ids.map(id => `### ${id}, M-01: the question ${id}\n\n- Today: the code at 7652c3e.\n\n`).join('')
  const sections = `## For the owner's eye\n\n${eye}\n## Escalated\n\n${escalated}\n`
  return `# Delegated rulings of batch-15\n\n${entries}${sections}REPORT COMPLETE\n`
}

/** The message of the refusal that rulings_record answers for `input`. */
async function refusalOf(ports: Ports, input: Input = { prep: 'batch-15' }): Promise<string> {
  const refused = await recordRulings(ports, PROJECT, CALL, input).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(Refusal)
  return (refused as Refusal).message
}

test("addRuling refuses an owner's ruling with no words and records one line with the words of one that has them", async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: open\ntasks: {}\n'))
  const ports = world.ports()
  const ruling = { lane: 12, by: 'owner', text: 'Keep the CSV export beside the new one' }

  await expect(addRuling(ports, PROJECT, CALL, ruling)).rejects.toBeInstanceOf(Refusal)
  await addRuling(ports, PROJECT, CALL, { ...ruling, words: 'leave the old csv export in for now' })

  expect(await loadRulings(ports, '/product/pipeline/lanes/012-batch-15-api/ledger/rulings.yaml')).toEqual([
    {
      id: 'K-001',
      at: '2026-11-17T08:00Z',
      by: 'owner',
      text: 'Keep the CSV export beside the new one',
      words: 'leave the old csv export in for now',
    },
  ])
})

// Catches a home that falls back to the prefix of a lane, so that the first ruling of a prep takes K-001.
test('the first ruling of the prep batch-15 takes P-001 beside lane 012, whose rulings hold K-001', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\n')
  world.put(
    '/product/pipeline/lanes/012-batch-15-api/ledger/rulings.yaml',
    '- {id: K-001, at: 2026-11-16T08:00Z, by: controller, text: Sort by date, reason: The list reads by date}\n',
  )
  world.put('/product/pipeline/preps/batch-15/prep.yaml', 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\n')
  const ports = world.ports()

  const answer = await addRuling(ports, PROJECT, CALL, {
    prep: 'batch-15',
    by: 'controller',
    text: 'Open the API lane first',
    reason: 'The app lane builds on it',
  })

  expect(parse(answer)).toEqual({ id: 'P-001' })
  expect(await loadRulings(ports, '/product/pipeline/preps/batch-15/rulings.yaml')).toEqual([
    {
      id: 'P-001',
      at: '2026-11-17T08:00Z',
      by: 'controller',
      text: 'Open the API lane first',
      reason: 'The app lane builds on it',
    },
  ])
})

test('rulings_record of batch-15 records QF3 with its sentence for the eye and QF4 as P-001 and P-002', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()

  const answer = await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15' })

  expect(parse(answer)).toEqual({
    recorded: { QF3: 'P-001', QF4: 'P-002' },
    left_out: { escalated: [], hangs_on: [], named: [] },
  })
  expect(await loadRulings(ports, RULINGS)).toEqual([
    {
      id: 'P-001',
      at: '2026-11-17T08:00Z',
      by: 'controller',
      text:
        'QF3 (the audit row of a sweep that deletes nothing): The sweep writes its row with the count 0. The service ' +
        "lane, the task SF2. FOR THE OWNER'S EYE: The audit page lists a row for every night.",
      reason: 'Every quiet night reads as a missed run.',
      eye: true,
    },
    QF4_RULING,
  ])
})

// The call names QA2 and QB7 under except as well. Catches an order of the causes that puts except ahead of escalate
// and hangs_on, which hides the escalation of QA2 and the question of the owner that QB7 waits for.
test('rulings_record of batch-15 leaves out the escalated QA2, QB7, which hangs on a question of the owner, and QC1, which the call names', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QA2", question: "the format of the export", ruling: "CSV.", lands: "The API lane.", reason: "The ' +
      'console reads CSV.", escalate: "The format of the export is a decision of the product."}\n' +
      '- {id: "QB7", question: "the columns of the export", ruling: "With CSV eight columns, with JSON the nested ' +
      'form.", lands: "The API lane.", reason: "The columns follow the format.", hangs_on: "QA1"}\n' +
      '- {id: "QC1", question: "the name of the flag", ruling: "--all.", lands: "The CLI lane.", reason: "The other ' +
      'flags read so."}\n' +
      QF4,
  )
  world.put(
    ENTRIES,
    entriesOf(['QA2', 'QB7', 'QC1', 'QF4'], '- QA2: the format of the export is a decision of the product.\n'),
  )
  const ports = world.ports()

  const answer = await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15', except: ['QA2', 'QB7', 'QC1'] })

  expect(parse(answer)).toEqual({
    recorded: { QF4: 'P-001' },
    left_out: { escalated: ['QA2'], hangs_on: ['QB7'], named: ['QC1'] },
  })
  expect(await loadRulings(ports, RULINGS)).toEqual([{ ...QF4_RULING, id: 'P-001' }])
})

test('rulings_record refuses the rows file whose third row QF5 lacks its reason, names QF5 and records nothing', async () => {
  const world = batch15()
  world.put(
    ROWS,
    `${QF3}${QF4}- {id: "QF5", question: "the order of the audit rows", ruling: "By date.", lands: "No change."}\n`,
  )
  world.put(ENTRIES, entriesOf(['QF3', 'QF4', 'QF5'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QF5')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses the row QF6 with the key escalte', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QF6", question: "the retention of the uploads", ruling: "Thirty days.", lands: "No change.", reason: ' +
      '"The contract names thirty days.", escalte: "The retention is a decision of the product."}\n',
  )
  world.put(ENTRIES, entriesOf(['QF6']))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('escalte')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses the row QF7 whose eye is true', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QF7", question: "the time of the sweep", ruling: "At 02:00.", lands: "The service lane.", reason: ' +
      '"The backups end at 01:30.", eye: true}\n',
  )
  world.put(ENTRIES, entriesOf(['QF7']))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QF7')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses a rows file that holds QF3 twice', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF3}`)
  world.put(ENTRIES, entriesOf(['QF3'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QF3')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses except QX9, which no row has', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports, { prep: 'batch-15', except: ['QX9'] })).toContain('QX9')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record of batch-15 with no rows file is refused', async () => {
  const world = batch15()
  world.put(ENTRIES, entriesOf([]))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('delegated-rows.yaml')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses the row QF8 whose eye reads No.', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QF8", question: "the log level of the sweep", ruling: "Info.", lands: "No change.", reason: "An ' +
      'operator reads the count at info.", eye: "No."}\n',
  )
  world.put(ENTRIES, entriesOf(['QF8']))
  const ports = world.ports()

  const refusal = await refusalOf(ports)

  expect(refusal).toContain('QF8')
  expect(refusal).toContain('eye')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses the row QB4, which no entry heads', async () => {
  const world = batch15()
  world.put(
    ROWS,
    `${QF3}${QF4}- {id: "QB4", question: "the owner of the export", ruling: "The API lane.", lands: "No change.", ` +
      'reason: "The API lane holds the route."}\n',
  )
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QB4')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses the entry QF4, which has no row', async () => {
  const world = batch15()
  world.put(ROWS, QF3)
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QF4')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record refuses QA2, which the section Escalated lists and whose row lacks escalate, and QF4, whose row holds escalate and which the section does not list', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QA2", question: "the format of the export", ruling: "CSV.", lands: "The API lane.", reason: "The ' +
      'console reads CSV."}\n' +
      '- {id: "QF4", question: "two sweeps in one night", ruling: "As built.", lands: "No change.", reason: "The ' +
      'lock of the scheduler covers a second start.", escalate: "The schedule is a decision of the operator."}\n',
  )
  world.put(ENTRIES, entriesOf(['QA2', 'QF4'], '- QA2: the format of the export is a decision of the product.\n'))
  const ports = world.ports()

  const refusal = await refusalOf(ports)

  expect(refusal).toContain('QA2')
  expect(refusal).toContain('QF4')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

// The bullet names the item beside the question, so its id reads QA2, MA2. Catches a check of the section through the
// rows alone, which lets the row QA2 without escalate pass as a ruling of the controller.
test('rulings_record refuses the section Escalated that lists QA2, MA2 beside the row QA2 without escalate', async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QA2", question: "the format of the export", ruling: "CSV.", lands: "The API lane.", reason: "The ' +
      `console reads CSV."}\n${QF4}`,
  )
  world.put(ENTRIES, entriesOf(['QA2', 'QF4'], '- QA2, MA2: the format of the export is a decision of the product.\n'))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QA2, MA2')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

// The entry of QF3 reads "For the owner's eye: yes", and its row dropped the sentence. Catches a record of QF3 with no
// mark, which the owner never sees in the list after the walk.
test("rulings_record refuses the row QF3 without eye, which the section For the owner's eye lists", async () => {
  const world = batch15()
  world.put(
    ROWS,
    '- {id: "QF3", question: "the audit row of a sweep that deletes nothing", ruling: "The sweep writes its row with ' +
      'the count 0.", lands: "The service lane, the task SF2.", reason: "Every quiet night reads as a missed run."}\n' +
      QF4,
  )
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('QF3')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

test('rulings_record of batch-15 called a second time is refused and names QF3 and QF4', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(ENTRIES, entriesOf(['QF3', 'QF4'], 'none\n', QF3_EYE))
  const ports = world.ports()
  await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15' })

  const refusal = await refusalOf(ports)

  expect(refusal).toContain('QF3')
  expect(refusal).toContain('QF4')
  expect((await loadRulings(ports, RULINGS)).map(ruling => ruling.id)).toEqual(['P-001', 'P-002'])
})

test("rulings_record of batch-15 records QF3, which the section For the owner's eye lists, and QF4 beside the section Escalated that reads none", async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(
    ENTRIES,
    '# Delegated rulings of batch-15\n\n' +
      '### QF3, M-01: the audit row of a sweep that deletes nothing\n\n- Escalate: no.\n\n' +
      '### QF4, M-02: two sweeps in one night\n\n- Escalate: no.\n\n' +
      "## For the owner's eye\n\n- QF3: The audit page lists a row for every night.\n\n" +
      '## Escalated\n\nnone\n\nREPORT COMPLETE\n',
  )
  const ports = world.ports()

  await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15' })

  expect((await loadRulings(ports, RULINGS)).map(ruling => ruling.id)).toEqual(['P-001', 'P-002'])
})

// The read stopped after the section Escalated and before its closing line. Catches a record of the matching pairs of a
// read that has not finished, after which the refusal of rows on record blocks the rest of the batch.
test('rulings_record refuses the entries file of QF3 and QF4 that does not end with REPORT COMPLETE and records nothing', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(
    ENTRIES,
    '# Delegated rulings of batch-15\n\n' +
      '### QF3, M-01: the audit row of a sweep that deletes nothing\n\n- Escalate: no.\n\n' +
      '### QF4, M-02: two sweeps in one night\n\n- Escalate: no.\n\n' +
      "## For the owner's eye\n\n- QF3: The audit page lists a row for every night.\n\n" +
      '## Escalated\n\nnone\n',
  )
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('REPORT COMPLETE')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

// A checkout with no .gitattributes holds the entries file with CRLF. Catches lines compared with their carriage
// return, which find neither the section Escalated nor the closing line and refuse a file that holds both.
test('rulings_record of batch-15 reads the entries file in CRLF and leaves out the escalated QA2', async () => {
  const world = batch15()
  world.put(ROWS, `${QA2}${QF4}`)
  world.put(
    ENTRIES,
    entriesOf(['QA2', 'QF4'], '- QA2: the format of the export is a decision of the product.\n').replaceAll('\n', '\r\n'),
  )
  const ports = world.ports()

  const answer = await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15' })

  expect(parse(answer)).toEqual({
    recorded: { QF4: 'P-001' },
    left_out: { escalated: ['QA2'], hangs_on: [], named: [] },
  })
})

// The read wrote its closing line and no section Escalated. Catches a check of the closing line alone, under which the
// rows agree with the rest of the file and both go on record.
test('rulings_record refuses the entries file of QF3 and QF4 that ends with REPORT COMPLETE and holds no section Escalated, and records nothing', async () => {
  const world = batch15()
  world.put(ROWS, `${QF3}${QF4}`)
  world.put(
    ENTRIES,
    '# Delegated rulings of batch-15\n\n' +
      '### QF3, M-01: the audit row of a sweep that deletes nothing\n\n- Escalate: no.\n\n' +
      '### QF4, M-02: two sweeps in one night\n\n- Escalate: no.\n\n' +
      "## For the owner's eye\n\n- QF3: The audit page lists a row for every night.\n\n" +
      'REPORT COMPLETE\n',
  )
  const ports = world.ports()

  expect(await refusalOf(ports)).toContain('## Escalated')
  expect(await loadRulings(ports, RULINGS)).toEqual([])
})

// Catches lines compared with their closing spaces, which find no section Escalated and refuse the file. The CRLF test
// passes under a split on CRLF that keeps those spaces.
test('rulings_record of batch-15 reads the entries file whose line ## Escalated ends with a space and leaves out the escalated QA2', async () => {
  const world = batch15()
  world.put(ROWS, `${QA2}${QF4}`)
  world.put(
    ENTRIES,
    entriesOf(['QA2', 'QF4'], '- QA2: the format of the export is a decision of the product.\n').replace(
      '## Escalated\n',
      '## Escalated \n',
    ),
  )
  const ports = world.ports()

  const answer = await recordRulings(ports, PROJECT, CALL, { prep: 'batch-15' })

  expect(parse(answer)).toEqual({
    recorded: { QF4: 'P-001' },
    left_out: { escalated: ['QA2'], hangs_on: [], named: [] },
  })
})
