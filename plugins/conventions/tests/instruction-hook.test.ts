import type { InstructionFile } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const READ = '# Rules\n\n<!-- kept for the editor -->\nSay why in a comment.\n<!-- end of the rules -->\n'
const BUNDLED = {
  path: expect.stringMatching(/^\/.+\/instructions\/conventions\.md$/),
  kind: 'user',
  content: '# Rules\n\n\nSay why in a comment.\n\n',
}

const MANAGED: InstructionFile = { path: '/etc/claude-code/CLAUDE.md', kind: 'managed', content: 'Managed policy.' }
const USER: InstructionFile = { path: '/home/dev/.claude/CLAUDE.md', kind: 'user', content: 'Global rules.' }
const PROJECT: InstructionFile = { path: '/work/app/CLAUDE.md', kind: 'project', content: 'Project rules.' }
// The comments' lines are gone here and blank lines in the hook's copy, so the two differ in white space alone.
const PROJECT_COPY: InstructionFile = {
  path: '/work/app/CLAUDE.md',
  kind: 'project',
  content: '# Rules\n\nSay why in a comment.\n',
}

test('the bundled file joins a list once, behind its managed and user files', async ($, on) => {
  const received: (readonly InstructionFile[] | undefined)[] = []
  on('fs.read', () => ({ value: READ }))
  on('prompt.context', (_, e) => {
    received.push(e.instructionFiles)
    return { blocks: e.blocks }
  })

  await $.prompt.context({ blocks: [], instructionFiles: [PROJECT_COPY] })
  await $.prompt.context({ blocks: [], instructionFiles: [MANAGED, USER, PROJECT] })

  expect(received).toEqual([[PROJECT_COPY], [MANAGED, USER, BUNDLED, PROJECT]])
})

test('an empty list gets the bundled file as its one entry', async ($, on) => {
  const received: (readonly InstructionFile[] | undefined)[] = []
  on('fs.read', () => ({ value: READ }))
  on('prompt.context', (_, e) => {
    received.push(e.instructionFiles)
    return { blocks: e.blocks }
  })

  await $.prompt.context({ blocks: [], instructionFiles: [] })

  expect(received).toEqual([[BUNDLED]])
})

test('a claudeMd block that a hook above rewrote still reaches the hooks beneath', async ($, on) => {
  const received: (readonly InstructionFile[] | undefined)[] = []
  on('fs.read', () => ({ value: READ }))
  on('prompt.context', (_, e) => {
    received.push(e.instructionFiles)
    return { blocks: e.blocks }
  })

  await $.prompt.context({ blocks: [{ name: 'claudeMd', text: 'Rules that a hook above wrote.' }] })

  expect(received).toEqual([undefined])
})
