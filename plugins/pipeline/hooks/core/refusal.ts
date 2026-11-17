export class Refusal extends Error {
  constructor(
    readonly reason: string,
    readonly nextStep: string,
  ) {
    super(`${reason} Next: ${nextStep}`)
    this.name = 'Refusal'
  }
}
