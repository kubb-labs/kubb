import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findSpecFiles, readSpecInfo } from './spec-files.ts'

describe('project detection', () => {
  let cwd: string

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'kubb-init-'))
  })

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true })
  })

  describe('findSpecFiles', () => {
    it('finds specs shallowest first and skips node_modules, dist, and folders past the depth', async () => {
      for (const dir of ['api', 'node_modules/pkg', 'dist', 'a/b/c/d']) mkdirSync(join(cwd, dir), { recursive: true })
      for (const file of [
        'openapi.yaml',
        'api/swagger.json',
        'api/petstore.yaml',
        'node_modules/pkg/openapi.yaml',
        'dist/openapi.json',
        'a/b/c/d/openapi.yml',
      ]) {
        writeFileSync(join(cwd, file), '')
      }

      expect(await findSpecFiles(cwd)).toStrictEqual(['./openapi.yaml', './api/swagger.json'])
    })

    it('matches an uppercase extension', async () => {
      writeFileSync(join(cwd, 'OpenAPI.JSON'), '')

      expect(await findSpecFiles(cwd)).toStrictEqual(['./OpenAPI.JSON'])
    })
  })

  describe('readSpecInfo', () => {
    it('reads the version and counts the operations in a YAML spec', async () => {
      writeFileSync(
        join(cwd, 'openapi.yaml'),
        "openapi: '3.1.0'\npaths:\n  /pets:\n    get:\n      summary: List\n    post:\n      summary: Add\n  /pets/{id}:\n    delete:\n      summary: Remove\n",
      )

      expect(await readSpecInfo(join(cwd, 'openapi.yaml'))).toStrictEqual({ version: '3.1.0', operations: 3 })
    })
  })
})
