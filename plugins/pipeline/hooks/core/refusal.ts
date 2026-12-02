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
