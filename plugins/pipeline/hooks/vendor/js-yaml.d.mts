// js-yaml ships no declarations, so these cover the two functions that the hooks module calls.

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
}

export function dump(value: unknown, options?: DumpOptions): string

export function load(text: string, options?: LoadOptions): unknown
