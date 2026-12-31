import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { studioDiagnostics } from './studio-diagnostics.ts'

describe('studioDiagnostics', () => {
  it('has a section for every code on the diagnostics docs page', async () => {
    const page = await readFile(new URL('../../../../docs/6.x/reference/diagnostics.md', import.meta.url), 'utf8')
    const missing = Object.values(studioDiagnostics).filter(({ code }) => !page.includes(`### ${code} {#`))

    expect(missing).toEqual([])
  })
})
