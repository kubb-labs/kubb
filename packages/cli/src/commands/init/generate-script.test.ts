import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addGenerateScript } from './generate-script.ts'

describe('project detection', () => {
  let cwd: string

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'kubb-init-'))
  })

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true })
  })

  describe('addGenerateScript', () => {
    it('never overwrites an existing generate script', async () => {
      const source = JSON.stringify({ scripts: { generate: 'orval' } })
      writeFileSync(join(cwd, 'package.json'), source)

      expect(await addGenerateScript(cwd)).toBe(false)
      expect(readFileSync(join(cwd, 'package.json'), 'utf-8')).toBe(source)
    })
  })
})
