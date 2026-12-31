import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addGenerateScript, generateScript } from './generate-script.ts'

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

    it('adds the script when scripts is null', async () => {
      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'app', scripts: null }))

      expect(await addGenerateScript(cwd)).toBe(true)
      expect(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf-8'))).toStrictEqual({ name: 'app', scripts: { generate: 'kubb generate' } })
    })
  })

  describe('generateScript', () => {
    it('reads no script from a package.json that holds null', async () => {
      writeFileSync(join(cwd, 'package.json'), 'null')

      expect(await generateScript(cwd)).toBeUndefined()
    })
  })
})
