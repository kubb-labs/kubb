import { generateKeyPairSync, hash, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  generateRunnerKey,
  getRunnerPostQuantumPublicKey,
  getRunnerPublicKey,
  getTokenRefreshPayload,
  signRunnerPayload,
  signRunnerPayloadPostQuantum,
  verifyRunnerPostQuantumSignature,
  verifyRunnerSignature,
} from './runner-key.ts'
import { RunnerSignatureContext } from '../protocol.ts'

const privateKey = generateRunnerKey()
const publicKey = getRunnerPublicKey(privateKey)

describe('runner key', () => {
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

  it('signs with ML-DSA-65 too, which verifies with the post-quantum public key, for its own context only', () => {
    const pqPublicKey = getRunnerPostQuantumPublicKey(privateKey)!
    const signature = signRunnerPayloadPostQuantum({ privateKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge' })!

    expect(pqPublicKey).toMatch(/^[A-Za-z0-9_-]{2632}$/)
    expect(Buffer.from(signature, 'base64url')).toHaveLength(3309)
    expect(verifyRunnerPostQuantumSignature({ publicKey: pqPublicKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature })).toBe(true)
    expect(verifyRunnerPostQuantumSignature({ publicKey: pqPublicKey, context: RunnerSignatureContext.TOKEN_REFRESH, payload: 'challenge', signature })).toBe(
      false,
    )
    expect(verifyRunnerPostQuantumSignature({ publicKey: pqPublicKey, context: RunnerSignatureContext.CONNECT, payload: 'other', signature })).toBe(false)
    expect(
      verifyRunnerPostQuantumSignature({
        publicKey: getRunnerPostQuantumPublicKey(generateRunnerKey())!,
        context: RunnerSignatureContext.CONNECT,
        payload: 'challenge',
        signature,
      }),
    ).toBe(false)
    const classical = generateKeyPairSync('ed25519')
    expect(
      verifyRunnerPostQuantumSignature({
        publicKey: classical.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
        context: RunnerSignatureContext.CONNECT,
        payload: 'challenge',
        signature: sign(null, Buffer.from(`${RunnerSignatureContext.CONNECT}\nchallenge`), classical.privateKey).toString('base64url'),
      }),
    ).toBe(false)
    expect(verifyRunnerPostQuantumSignature({ publicKey: 'not-a-key', context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature })).toBe(false)
    expect(verifyRunnerPostQuantumSignature({ publicKey: pqPublicKey, context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature: '!' })).toBe(
      false,
    )
  })

  it('keeps signing with a key from before the ML-DSA block, which has no post-quantum half', () => {
    const legacy = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' })
    const signature = signRunnerPayload({ privateKey: legacy, context: RunnerSignatureContext.CONNECT, payload: 'challenge' })

    expect(verifyRunnerSignature({ publicKey: getRunnerPublicKey(legacy), context: RunnerSignatureContext.CONNECT, payload: 'challenge', signature })).toBe(
      true,
    )
    expect(getRunnerPostQuantumPublicKey(legacy)).toBeUndefined()
    expect(signRunnerPayloadPostQuantum({ privateKey: legacy, context: RunnerSignatureContext.CONNECT, payload: 'challenge' })).toBeUndefined()
  })
})
