import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'check-kubb.sh')
const projects: Array<string> = []

afterEach(async () => {
  await Promise.all(projects.splice(0).map((project) => rm(project, { recursive: true, force: true })))
})

async function project(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'kubb-hook-'))
  projects.push(dir)
  for (const [file, content] of Object.entries(files)) {
    await mkdir(join(dir, file, '..'), { recursive: true })
    await writeFile(join(dir, file), content)
  }
  return dir
}

// A PATH without a global `kubb`, so only the project decides.
function runHook(cwd: string) {
  return spawnSync('sh', [script], { cwd, env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8' })
}

describe('check-kubb.sh', () => {
  it.each([
    ['an empty project', {}],
    ['a project with another dependency', { 'package.json': JSON.stringify({ devDependencies: { vitest: '^4.0.0' } }) }],
  ])('stays quiet in %s', async (_label, files) => {
    const result = runHook(await project(files))

    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
  })

  it.each([
    ['a kubb dependency', { 'package.json': JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }, null, 2) }],
    ['a kubb.config.ts', { 'kubb.config.ts': 'export default {}' }],
    ['a .kubbrc.mjs in .config', { '.config/.kubbrc.mjs': 'export default {}' }],
  ])('warns about a missing Kubb CLI in a project with %s', async (_label, files) => {
    const result = runHook(await project(files))

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('Kubb CLI not found')
  })

  it('passes a project that has the Kubb CLI installed', async () => {
    const dir = await project({ 'kubb.config.ts': 'export default {}', 'node_modules/.bin/kubb': '#!/bin/sh\n' })
    await chmod(join(dir, 'node_modules/.bin/kubb'), 0o755)

    expect(runHook(dir).status).toBe(0)
  })
})

describe('.mcp.json', () => {
  it('starts the MCP server from an installed kubb only, never one npx downloads', async () => {
    const config = JSON.parse(await readFile(join(import.meta.dirname, '..', '.mcp.json'), 'utf8')) as {
      mcpServers: { kubb: { command: string; args: Array<string> } }
    }

    expect(config.mcpServers.kubb).toStrictEqual({ command: 'npx', args: ['--no-install', 'kubb', 'mcp'] })
  })
})
