import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// `@napi-rs/keyring` is an optional peer dependency. This is a project that did not install it.
vi.mock('@napi-rs/keyring', () => {
  throw new Error("Cannot find package '@napi-rs/keyring'")
})

import { CredentialStore } from './credentials.ts'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-home-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(home, { recursive: true, force: true })
})

describe('CredentialStore without @napi-rs/keyring', () => {
  const credentials = { studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter', privateKey: 'pem' }

  it('keeps the token and the runner key in the credential file', async () => {
    await new CredentialStore().write(credentials)

    expect(JSON.parse(await readFile(new CredentialStore().path, 'utf8'))).toMatchObject({ token: 'token', privateKey: 'pem' })
    await expect(new CredentialStore().read()).resolves.toMatchObject({ token: 'token', privateKey: 'pem' })
    await expect(new CredentialStore().tokenLocation()).resolves.toBe(new CredentialStore().path)
  })

  it('tips to install the package once a token is in the file', async () => {
    await expect(new CredentialStore().keychainTip()).resolves.toBeUndefined()

    await new CredentialStore().write(credentials)

    await expect(new CredentialStore().keychainTip()).resolves.toBe('Tip: install @napi-rs/keyring to keep the token in the system keychain, then pair again.')
  })

  it('clears the credential', async () => {
    await new CredentialStore().write(credentials)
    await new CredentialStore().clear()

    await expect(new CredentialStore().read()).resolves.toBeUndefined()
  })
})
