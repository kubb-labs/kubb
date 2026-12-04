import { describe, expect, it } from 'vitest'
import { tools } from './server.ts'

type ToolDefinition = {
  name: string
  title?: string
  description: string
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
}

const definitions = tools as unknown as Array<ToolDefinition>
const byName = (name: string) => definitions.find((definition) => definition.name === name)

describe('tools', () => {
  it('registers only kubb_generate and kubb_validate', () => {
    expect(definitions.map((definition) => definition.name)).toEqual(['kubb_generate', 'kubb_validate'])
  })

  it.each(definitions)('describes $name in three sentences or more, with a title', ({ title, description }) => {
    expect(title).toBeTruthy()
    expect(description.split(/\.(?:\s|$)/).filter(Boolean).length).toBeGreaterThanOrEqual(3)
  })

  it('marks kubb_validate as read-only', () => {
    expect(byName('kubb_validate')?.annotations).toMatchObject({ readOnlyHint: true })
  })

  it('marks kubb_generate as destructive', () => {
    expect(byName('kubb_generate')?.annotations).toMatchObject({ destructiveHint: true })
  })
})
