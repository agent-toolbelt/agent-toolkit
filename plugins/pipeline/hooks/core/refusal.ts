export class Refusal extends Error {
  constructor(
    readonly reason: string,
    readonly nextStep: string,
  ) {
    super(`${reason} Next: ${nextStep}`)
    this.name = 'Refusal'
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The next step of a refusal would mislead where the text goes on with steps of its own. */
export function reasonOf(error: unknown): string {
  return error instanceof Refusal ? error.reason : errorText(error)
}
