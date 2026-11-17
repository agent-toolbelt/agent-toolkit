export type Role = 'author' | 'implementer' | 'reader' | 'reviewer'

/** The keys of `pipeline/project.yaml`. */
export type Profile = {
  project: string
  lanes: { first: number }
  code: Array<{ name: string; path: string; branch: string; sources: string[]; chunks: string[] }>
  gates: { full: string }
  landing: { merge: string; push: string }
  seats: { route: string; effort: string }
  staffing: {
    floor: string
    roles: Record<Role, string>
    /** The deviations of a task class, by class. */
    classes: Record<string, Partial<Record<Role, string>>>
    /** The deviations of a dispatch purpose, by purpose. */
    purposes: Record<string, string>
    /** The model of the third fix round. */
    escalation: string
    fable_models: string[]
    fable_limit: number
    estimates: { author: number; implementer: number; reviewer: number; fix_rate: number }
  }
}
