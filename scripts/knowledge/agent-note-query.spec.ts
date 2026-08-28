import { describe, expect, it } from 'vitest'
import {
  queryAgentNotes,
  renderAgentNoteQuery,
  type AgentNoteRecord,
} from './agent-note-query.ts'

function record(partial: Partial<AgentNoteRecord>): AgentNoteRecord {
  return {
    lifecycle: 'implemented',
    rel: 'implemented/process/example.md',
    date: '2026-08-28',
    path: '.agents/notes/implemented/process/example.md',
    title: 'Example decision',
    status: 'implemented',
    content: '## Problem\nA durable owner is required.',
    className: 'process',
    ...partial,
  }
}

describe('agent note query', () => {
  it('filters literal content, lifecycle, and class with stable newest-first order', () => {
    const result = queryAgentNotes([
      record({ date: '2026-08-20', path: '.agents/notes/implemented/process/old.md', rel: 'implemented/process/old.md', title: 'Old', content: 'owner' }),
      record({ date: '2026-08-28', path: '.agents/notes/implemented/architecture/new.md', rel: 'implemented/architecture/new.md', className: 'architecture', title: 'New owner decision', content: 'Owner and lease.' }),
      record({ lifecycle: 'proposed', date: '2026-08-29', path: '.agents/notes/proposed/process/future.md', rel: 'proposed/process/future.md', title: 'Future', content: 'owner' }),
    ], { query: 'OWNER', lifecycle: 'implemented', className: 'architecture' })
    expect(result).toMatchObject({ matched: 1, returned: 1, truncated: false })
    expect(result.notes.map(note => note.path)).toEqual(['.agents/notes/implemented/architecture/new.md'])
  })

  it('reports truncation and renders metadata without note bodies', () => {
    const result = queryAgentNotes([
      record({ date: '2026-08-27', path: '.agents/notes/implemented/process/b.md', rel: 'implemented/process/b.md', title: 'B' }),
      record({ date: '2026-08-28', path: '.agents/notes/implemented/process/a.md', rel: 'implemented/process/a.md', title: 'A', content: 'secret-like body should not render' }),
    ], { limit: 1 })
    expect(result).toMatchObject({ matched: 2, returned: 1, truncated: true })
    const rendered = renderAgentNoteQuery(result)
    expect(rendered).toContain('.agents/notes/implemented/process/a.md')
    expect(rendered).toContain('increase --limit')
    expect(rendered).not.toContain('secret-like body')
  })

  it('rejects non-positive or unsafe limits', () => {
    expect(() => queryAgentNotes([], { limit: 0 })).toThrow(/positive safe integer/)
    expect(() => queryAgentNotes([], { limit: Number.MAX_SAFE_INTEGER + 1 })).toThrow(/positive safe integer/)
  })
})
