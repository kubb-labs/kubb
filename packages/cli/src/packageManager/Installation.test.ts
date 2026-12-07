import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createInstallation, detectInstallation } from './Installation.ts'

let cwd: string | undefined

afterEach(async () => {
  if (cwd) await rm(cwd, { recursive: true, force: true })
  cwd = undefined
})

describe('detectInstallation', () => {
  it.each([
    ['/usr/local/lib/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['/home/me/.nvm/versions/node/v24.19.0/lib/node_modules/@kubb/cli/bin/kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\kubb\\bin\\kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['/home/me/.local/share/pnpm/global/5/.pnpm/kubb@5.14.2/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['/Users/me/Library/pnpm/global/5/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['/home/me/.config/yarn/global/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'yarn' }],
    ['C:\\Users\\me\\AppData\\Local\\Yarn\\Data\\global\\node_modules\\kubb\\bin\\kubb.js', { kind: 'global', packageManager: 'yarn' }],
    ['/home/me/.bun/install/global/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'bun' }],
    ['/home/me/.volta/tools/image/packages/kubb/lib/node_modules/kubb/bin/kubb.js', { kind: 'volta' }],
    ['/home/me/.npm/_npx/1a2b3c/node_modules/kubb/bin/kubb.js', { kind: 'temporary' }],
    ['/home/me/.cache/pnpm/dlx/abc/node_modules/kubb/bin/kubb.js', { kind: 'temporary' }],
    ['/home/me/code/dlx/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/project/node_modules/.pnpm/kubb@5.14.2/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/project/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/work/pnpm/global/app/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/work/yarn/global/app/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/.local/share/pnpm/global/v11/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['C:\\Users\\me\\AppData\\Roaming\\nvm\\v22\\node_modules\\kubb\\bin\\kubb.js', { kind: 'local' }],
  ])('reads %s', (binPath, expected) => {
    expect(detectInstallation(binPath)).toStrictEqual(expected)
  })
})

describe('createInstallation', () => {
  it('reads the name of the package that owns the bin file', async () => {
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-installation-'))
    const packageDir = path.join(cwd, 'lib/node_modules/@kubb/cli')
    await mkdir(path.join(packageDir, 'bin'), { recursive: true })
    await writeFile(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@kubb/cli' }))
    await writeFile(path.join(packageDir, 'bin/kubb.js'), '')

    const installation = await createInstallation({ binPath: path.join(packageDir, 'bin/kubb.js') })

    expect(installation.packageName).toBe('@kubb/cli')
    expect(installation.spec).toBe('@kubb/cli@latest')
    expect(installation.globalPackageManager).toBe('npm')
  })

  it('treats a node_modules with no package.json above it as a global npm install', async () => {
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-installation-'))

    const installation = await createInstallation({ binPath: path.join(cwd, 'nvm/v22/node_modules/kubb/bin/kubb.js') })

    expect(installation.kind).toBe('global')
    expect(installation.globalPackageManager).toBe('npm')
  })

  it('finds the nearest package.json that lists the package, and the list it is in', async () => {
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-installation-'))
    const app = path.join(cwd, 'packages/api')
    await mkdir(app, { recursive: true })
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ dependencies: { kubb: '^5.0.0' } }))
    await writeFile(path.join(app, 'package.json'), JSON.stringify({ name: 'api' }))
    const installation = await createInstallation({ binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js') })

    expect(await installation.findDependency(app)).toStrictEqual({ root: cwd, mode: 'prod' })
    expect(await installation.findDependency(path.join(cwd, '..'))).toBeUndefined()
  })
})
