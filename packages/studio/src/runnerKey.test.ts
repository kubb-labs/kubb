import { hash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { generateRunnerKey, getRunnerPublicKey, getTokenRefreshPayload, signRunnerPayload, verifyRunnerSignature } from './runnerKey.ts'
import { RunnerSignatureContext } from './protocol.ts'

const privateKey = generateRunnerKey()
const publicKey = getRunnerPublicKey(privateKey)

describe('runner key', () => {
  it('is an Ed25519 PKCS #8 key whose public half is the raw 32-byte key in base64url', () => {
    expect(privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n/)
    expect(Buffer.from(publicKey, 'base64url')).toHaveLength(32)
    expect(generateRunnerKey()).not.toBe(privateKey)
  })

  it('signs a payload that verifies with the public key, for its own context only', () => {
    const signature = signRunnerPayload({ privateKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge' })

    expect(Buffer.from(signature, 'base64url')).toHaveLength(64)
    expect(verifyRunnerSignature({ publicKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature })).toBe(true)
    expect(verifyRunnerSignature({ publicKey, context: RunnerSignatureContext.TOKEN_REFRESH, payload: 'challenge', signature })).toBe(false)
    expect(verifyRunnerSignature({ publicKey, context: RunnerSignatureContext.CONNECT, payload: 'other', signature })).toBe(false)
    expect(
      verifyRunnerSignature({ publicKey: getRunnerPublicKey(generateRunnerKey()), context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature }),
    ).toBe(false)
  })

  it('returns false instead of throwing for a malformed key or signature', () => {
    const signature = signRunnerPayload({ privateKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge' })

    expect(verifyRunnerSignature({ publicKey: 'not-a-key', context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature })).toBe(false)
    expect(verifyRunnerSignature({ publicKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature: 'short' })).toBe(false)
  })

  it('binds a refresh to the time and the SHA-256 of the token', () => {
    expect(getTokenRefreshPayload({ token: 'token', signedAt: 1700000000000 })).toBe(`1700000000000\n${hash('sha256', 'token')}`)
  })
})
