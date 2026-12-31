import { createPublicKey, generateKeyPairSync, hash, sign, verify } from 'node:crypto'
import { defined } from '@internals/utils'
import type { RunnerSignatureContext } from '../protocol.ts'

function signedBytes({ context, payload }: { context: RunnerSignatureContext; payload: string }): Buffer {
  return Buffer.from(`${context}\n${payload}`, 'utf8')
}

/**
 * Creates the runner's Ed25519 key as a PKCS #8 PEM string, to store with the token.
 */
export function generateRunnerKey(): string {
  return generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' })
}

/**
 * Returns the raw 32-byte public key of `privateKey`, base64url without padding.
 */
export function getRunnerPublicKey(privateKey: string): string {
  return defined(createPublicKey(privateKey).export({ format: 'jwk' }).x)
}

/**
 * Signs `payload` for `context` and returns the Ed25519 signature in base64url.
 */
export function signRunnerPayload({ privateKey, context, payload }: { privateKey: string; context: RunnerSignatureContext; payload: string }): string {
  return sign(null, signedBytes({ context, payload }), privateKey).toString('base64url')
}

/**
 * Checks a {@link signRunnerPayload} signature. Malformed input returns `false` and never throws.
 */
export function verifyRunnerSignature({
  publicKey,
  context,
  payload,
  signature,
}: {
  publicKey: string
  context: RunnerSignatureContext
  payload: string
  signature: string
}): boolean {
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: publicKey }, format: 'jwk' })
    return verify(null, signedBytes({ context, payload }), key, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

export function getTokenRefreshPayload({ token, signedAt }: { token: string; signedAt: number }): string {
  return `${signedAt}\n${hash('sha256', token)}`
}
