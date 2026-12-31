import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { resolveCacheDir } from '../generation/cache-storage.ts'
import { runConnection } from './connect-runner.ts'
import type { OpenRpc } from '../socket/rpc.ts'
import { type RunnerApi, RunnerMessage } from '../protocol.ts'
import { projectConfig } from '../testing.ts'

function startRunner(root: string) {
  const shutdown = new AbortController()
  const ready = Promise.withResolvers<RunnerApi>()
  const closed = Promise.withResolvers<{ code: number; reason: string }>()
  const openRpc: OpenRpc = ({ runner }) => {
    ready.resolve(runner)
    return {
      studio: { ping: vi.fn().mockResolvedValue(undefined) },
      opened: Promise.resolve(),
      closed: closed.promise,
      close: () => closed.resolve({ code: 1000, reason: '' }),
    }
  }
  const connection = runConnection({
    options: {
      root,
      token: 'test',
      studioUrl: 'https://studio.test',
      configPath: 'kubb.config.ts',
      version: 'test',
      permissions: { allowRead: true },
      loadConfigs: async () => [projectConfig({ projectRoot: root })],
      signal: shutdown.signal,
    },
    openRpc,
  })
  return {
    runner: ready.promise,
    async stop() {
      shutdown.abort()
      await connection.closed
    },
  }
}

it('reviews disk output, stages a run, and retains both across reconnects within separate budgets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-disk-output-'))
  await mkdir(join(root, 'src/gen'), { recursive: true })
  const original = '  // local note\nexport const pet = 0\n\n'
  await writeFile(join(root, 'src/gen/pet.ts'), original)
  await writeFile(join(root, 'src/gen/docs.html'), '<h1>Docs</h1>')
  vi.stubEnv('KUBB_RUNNER_MAX_GENERATIONS', '1')
  vi.stubEnv('KUBB_RUNNER_MAX_GENERATIONS_MB', String(64 / (1024 * 1024)))
  const instances = [startRunner(root)]
  const info = { runner: { slug: 'test' }, studioVersion: 'test' }
  try {
    const runner = await instances[0]!.runner
    const output = (await runner.connect(info)).config.configs[0]!.disk!
    await expect(runner.readFiles({ run: { id: output.run.id }, paths: ['src/gen/pet.ts'] })).resolves.toStrictEqual({ files: { 'src/gen/pet.ts': original } })
    await runner.startGeneration({ run: { id: 'generated' }, config: {} }).result()
    expect(await readFile(join(root, 'src/gen/pet.ts'), 'utf8')).toBe(original)
    await instances[0]!.stop()

    const restart = startRunner(root)
    instances.push(restart)
    const reconnected = await restart.runner
    expect((await reconnected.connect(info)).config.configs[0]!.disk?.run.id).toBe(output.run.id)
    await expect(reconnected.readFiles({ run: { id: 'generated' }, paths: ['src/gen/pet.ts'] })).resolves.toStrictEqual({
      files: { 'src/gen/pet.ts': 'export const pet = 1\n' },
    })
    const kept = await reconnected.readFiles({ run: { id: output.run.id }, paths: ['src/gen/pet.ts'] })
    expect(kept.files['src/gen/pet.ts']).toContain('  // local note')

    await writeFile(join(root, 'src/gen/pet.ts'), 'changed local output\n')
    const changed = (await reconnected.connect(info)).config.configs[0]!.disk!
    expect(changed.run.id).not.toBe(output.run.id)
    await expect(reconnected.readFiles({ run: { id: output.run.id }, paths: ['src/gen/pet.ts'] })).rejects.toThrow(RunnerMessage.GENERATION_GONE)
    await expect(reconnected.readFiles({ run: { id: 'generated' }, paths: ['src/gen/pet.ts'] })).resolves.toStrictEqual({
      files: { 'src/gen/pet.ts': 'export const pet = 1\n' },
    })
  } finally {
    await Promise.all(instances.map((instance) => instance.stop()))
    vi.unstubAllEnvs()
    await Promise.all([rm(root, { recursive: true, force: true }), rm(resolveCacheDir(root), { recursive: true, force: true })])
  }
})
