/**
 * Query active Agent Notes without creating a generated index or changing the note tree.
 * Results are derived from the lifecycle/class paths and current note contents.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { isEntry } from '../release/process.ts'
import { agentNoteRoot, walkAgentNoteTree, type AgentNote } from '../agent-note-tree.ts'

const LIFECYCLES = ['proposed', 'implemented', 'rejected'] as const
const CLASSES = ['feature', 'bug-fix', 'simplification', 'architecture', 'process', 'testing'] as const
const DEFAULT_LIMIT = 50

/** A current Agent Note with the fields useful for discovery. */
export interface AgentNoteRecord extends AgentNote {
  /** Repository-relative link to the English note. */
  readonly path: string
  /** H1 title, or a deterministic fallback for malformed notes. */
  readonly title: string
  /** Lifecycle status line, or a deterministic fallback for malformed notes. */
  readonly status: string
  /** Current note text used for literal search. */
  readonly content: string
  /** Class encoded by the note path. */
  readonly className: string
}

/** Filters for a literal, read-only Agent Note query. */
export interface AgentNoteQueryOptions {
  /** Case-insensitive literal text matched against the path, title, status, and body. */
  readonly query?: string
  /** Restrict results to one active lifecycle. */
  readonly lifecycle?: string
  /** Restrict results to one note class. */
  readonly className?: string
  /** Maximum number of records returned after deterministic sorting. */
  readonly limit?: number
}

/** Bounded query output with enough metadata to detect truncation. */
export interface AgentNoteQueryResult {
  /** Number of records matching the filters before the limit. */
  readonly matched: number
  /** Number of records returned. */
  readonly returned: number
  /** Whether the limit omitted matching records. */
  readonly truncated: boolean
  /** Matching records sorted newest-first, then by path. */
  readonly notes: readonly AgentNoteRecord[]
}

function compareNotes(left: AgentNoteRecord, right: AgentNoteRecord): number {
  if (left.date !== right.date) return left.date > right.date ? -1 : 1
  return left.path < right.path ? -1 : left.path > right.path ? 1 : 0
}

function classFromPath(rel: string): string {
  return rel.split('/')[1] ?? '<unknown>'
}

function firstLine(content: string, pattern: RegExp, fallback: string): string {
  return pattern.exec(content)?.[1]?.trim() ?? fallback
}

/** Read the active Agent Note tree into records without writing an index. */
export function readAgentNoteRecords(): readonly AgentNoteRecord[] {
  const walked = walkAgentNoteTree()
  if (walked.errors.length > 0) throw new Error(`agent-note-query: invalid note tree:\n${walked.errors.join('\n')}`)
  return walked.notes.map((note) => {
    const content = readFileSync(resolve(agentNoteRoot, note.rel), 'utf8')
    const path = `.agents/notes/${note.rel}`
    return {
      ...note,
      path,
      title: firstLine(content, /^# Agent Note:\s+(.+)$/m, path),
      status: firstLine(content, /^Status:\s*(.+)$/m, 'unknown'),
      content,
      className: classFromPath(note.rel),
    }
  })
}

/** Apply deterministic filters and a result limit to active Agent Note records. */
export function queryAgentNotes(
  records: readonly AgentNoteRecord[],
  options: AgentNoteQueryOptions = {},
): AgentNoteQueryResult {
  const limit = options.limit ?? DEFAULT_LIMIT
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('agent-note-query: limit must be a positive safe integer')
  const query = options.query?.trim().toLocaleLowerCase('en-US')
  const filtered = records
    .filter(note => options.lifecycle === undefined || note.lifecycle === options.lifecycle)
    .filter(note => options.className === undefined || note.className === options.className)
    .filter(note => query === undefined || query.length === 0 || `${note.path}\n${note.title}\n${note.status}\n${note.content}`.toLocaleLowerCase('en-US').includes(query))
    .sort(compareNotes)
  const notes = filtered.slice(0, limit)
  return {
    matched: filtered.length,
    returned: notes.length,
    truncated: notes.length < filtered.length,
    notes,
  }
}

function publicRecord(note: AgentNoteRecord): Omit<AgentNoteRecord, 'content'> {
  const { content: _content, ...record } = note
  return record
}

/** Render a compact human-readable result without exposing full note bodies. */
export function renderAgentNoteQuery(result: AgentNoteQueryResult): string {
  const lines = [`agent-notes: ${String(result.returned)} of ${String(result.matched)} active note(s)`]
  for (const note of result.notes) {
    lines.push(`- ${note.path} [${note.lifecycle}/${note.className}] ${note.date} — ${note.title}`)
  }
  if (result.truncated) lines.push('note: output is limited; increase --limit to inspect more matches')
  return lines.join('\n')
}

function usage(): string {
  return [
    'Usage: pnpm run knowledge:notes -- [options]',
    '',
    '  --query=TEXT       case-insensitive literal search across note metadata and body',
    '  --lifecycle=NAME   proposed, implemented, or rejected',
    '  --class=NAME       feature, bug-fix, simplification, architecture, process, or testing',
    `  --limit=N           maximum returned records (default: ${String(DEFAULT_LIMIT)})`,
    '  --json              emit bounded JSON records without note bodies',
    '  --help              show this help',
  ].join('\n')
}

function oneOf(value: string, allowed: readonly string[], label: string): string {
  if (!allowed.includes(value)) throw new Error(`agent-note-query: ${label} must be one of ${allowed.join(', ')}`)
  return value
}

function parseLimit(value: string): number {
  const limit = Number(value)
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('agent-note-query: --limit must be a positive safe integer')
  return limit
}

function main(): number {
  try {
    const { values } = parseArgs({
      args: process.argv[2] === '--' ? process.argv.slice(3) : process.argv.slice(2),
      options: {
        query: { type: 'string' },
        lifecycle: { type: 'string' },
        class: { type: 'string' },
        limit: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean' },
      },
      allowPositionals: false,
      strict: true,
    })
    if (values.help === true) {
      console.log(usage())
      return 0
    }
    const result = queryAgentNotes(readAgentNoteRecords(), {
      ...(values.query === undefined ? {} : { query: values.query }),
      ...(values.lifecycle === undefined ? {} : { lifecycle: oneOf(values.lifecycle, LIFECYCLES, 'lifecycle') }),
      ...(values.class === undefined ? {} : { className: oneOf(values.class, CLASSES, 'class') }),
      ...(values.limit === undefined ? {} : { limit: parseLimit(values.limit) }),
    })
    if (values.json === true) {
      console.log(JSON.stringify({
        matched: result.matched,
        returned: result.returned,
        truncated: result.truncated,
        notes: result.notes.map(publicRecord),
      }, null, 2))
    } else {
      console.log(renderAgentNoteQuery(result))
    }
    return 0
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
}

if (isEntry(import.meta.url)) process.exitCode = main()
