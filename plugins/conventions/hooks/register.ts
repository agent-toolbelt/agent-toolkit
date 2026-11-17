import type { InstructionFile, Register } from 'claude-code'

// The engine hands in each file's text with its HTML comments stripped, so the bundled text takes the same form.
const COMMENT = /<!--[\s\S]*?-->/g

// What the engine leaves where it strips a comment is not documented, so each run of white space counts as one space.
function normalized(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export const register: Register = on => {
  on('prompt.context', async ($, e, next) => {
    const handed = e.instructionFiles
    // A hook above rewrote the claudeMd text, so its files are unknown and the engine takes no list from a hook.
    if (handed === undefined) {
      return next(e)
    }

    const path = `${$.plugin.root}/instructions/conventions.md`
    const content = (await $.fs.read(path)).replace(COMMENT, '')
    const text = normalized(content)
    if (handed.some(file => file.path === path || normalized(file.content) === text)) {
      return next(e)
    }

    // This is where the global instruction file stands, so a project's own files still come after the conventions.
    const at = handed.findLastIndex(file => file.kind === 'managed' || file.kind === 'user') + 1
    const bundled: InstructionFile = { path, kind: 'user', content }
    return next({ ...e, instructionFiles: [...handed.slice(0, at), bundled, ...handed.slice(at)] })
  })
}
