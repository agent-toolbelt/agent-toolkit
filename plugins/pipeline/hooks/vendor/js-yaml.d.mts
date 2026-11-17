// js-yaml ships no declarations, so these cover what the hooks module imports.

/** A set of the YAML types that a load resolves, opaque to the module. */
export type Schema = object

export const CORE_SCHEMA: Schema

export interface DumpOptions {
  condenseFlow?: boolean
  flowLevel?: number
  forceQuotes?: boolean
  indent?: number
  lineWidth?: number
  noArrayIndent?: boolean
  noCompatMode?: boolean
  noRefs?: boolean
  quotingType?: "'" | '"'
  replacer?: (key: string, value: unknown) => unknown
  skipInvalid?: boolean
  sortKeys?: boolean | ((a: string, b: string) => number)
  styles?: Record<string, string>
}

export interface LoadOptions {
  filename?: string
  json?: boolean
  maxDepth?: number
  maxTotalMergeKeys?: number
  schema?: Schema
}

export function dump(value: unknown, options?: DumpOptions): string

export function load(text: string, options?: LoadOptions): unknown
