import type { World } from './fakes'

/**
 * Makes `<checkout>/.git` and scripts the checkout `checkout` of a product repository on the branch `branch`: its git
 * folder, its top, the ref of its HEAD and a worktree list with this one checkout. A test that scripts one of these
 * commands itself does so before the call, since the first script of a lead wins.
 */
export function productAt(world: World, checkout = '/product', branch = 'main'): void {
  world.folder(`${checkout}/.git`)
  world.script(['git', '-C', checkout, 'rev-parse'], { exitCode: 0, stdout: `${checkout}/.git\n`, stderr: '' })
  world.script(['git', '-C', checkout, 'rev-parse', '--show-toplevel'], {
    exitCode: 0,
    stdout: `${checkout}\n`,
    stderr: '',
  })
  world.script(['git', '-C', checkout, 'symbolic-ref'], { exitCode: 0, stdout: `refs/heads/${branch}\n`, stderr: '' })
  world.script(['git', '-C', checkout, 'worktree', 'list'], {
    exitCode: 0,
    stdout: `worktree ${checkout}\nHEAD 7652c3e\nbranch refs/heads/${branch}\n\n`,
    stderr: '',
  })
}
