import { createPrivateKey, createPublicKey, generateKeyPairSync, hash, type KeyObject, sign, verify } from 'node:crypto'
import { defined } from '@internals/utils'
import type { RunnerSignatureContext } from '../protocol.ts'

/**
 * The post-quantum signature a runner key carries next to Ed25519: ML-DSA-65 (FIPS 204).
 */
const POST_QUANTUM_ALGORITHM = 'ml-dsa-65'
const PEM_BLOCK = /-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/g

function signedBytes({ context, payload }: { context: RunnerSignatureContext; payload: string }): Buffer {
  return Buffer.from(`${context}\n${payload}`, 'utf8')
}

/**
 * The keys in a runner key: the Ed25519 key, and the ML-DSA key when it has one. A key from before Kubb wrote the
 * second block has none.
 */
function readRunnerKey(privateKey: string): { classical: KeyObject; postQuantum: KeyObject | undefined } {
  const [classical, postQuantum] = privateKey.match(PEM_BLOCK) ?? []

  return { classical: createPrivateKey(classical ?? privateKey), postQuantum: postQuantum ? createPrivateKey(postQuantum) : undefined }
}

/**
 * Creates the runner key to store with the token: an Ed25519 key and an ML-DSA-65 key, as two PKCS #8 PEM blocks in
 * one string. Signing with both keeps a signature safe as long as either algorithm holds.
 */
export function generateRunnerKey(): string {
  const classical = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' })
  const postQuantum = generateKeyPairSync(POST_QUANTUM_ALGORITHM).privateKey.export({ format: 'pem', type: 'pkcs8' })

  return `${classical}${postQuantum}`
}

/**
 * Returns the raw 32-byte Ed25519 public key of `privateKey`, base64url without padding.
 */
export function getRunnerPublicKey(privateKey: string): string {
  return defined(createPublicKey(readRunnerKey(privateKey).classical).export({ format: 'jwk' }).x)
}

/**
 * Returns the ML-DSA-65 public key of `privateKey` as SPKI DER, base64url without padding. `undefined` for a key
 * without one.
 */
export function getRunnerPostQuantumPublicKey(privateKey: string): string | undefined {
  const { postQuantum } = readRunnerKey(privateKey)

  return postQuantum ? createPublicKey(postQuantum).export({ format: 'der', type: 'spki' }).toString('base64url') : undefined
}

/**
 * Signs `payload` for `context` and returns the Ed25519 signature in base64url.
 */
export function signRunnerPayload({ privateKey, context, payload }: { privateKey: string; context: RunnerSignatureContext; payload: string }): string {
  return sign(null, signedBytes({ context, payload }), readRunnerKey(privateKey).classical).toString('base64url')
}

/**
 * Signs `payload` for `context` with the ML-DSA-65 key and returns the signature in base64url. `undefined` for a key
 * without one.
 */
export function signRunnerPayloadPostQuantum({
  privateKey,
  context,
  payload,
}: {
  privateKey: string
  context: RunnerSignatureContext
  payload: string
}): string | undefined {
  const { postQuantum } = readRunnerKey(privateKey)

  return postQuantum ? sign(null, signedBytes({ context, payload }), postQuantum).toString('base64url') : undefined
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

/**
 * Checks a {@link signRunnerPayloadPostQuantum} signature against the key from {@link getRunnerPostQuantumPublicKey}.
 * Malformed input returns `false` and never throws.
 */
export function verifyRunnerPostQuantumSignature({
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
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' })
    // The slot takes an ML-DSA-65 key only, so a weaker key registered there never verifies.
    if (key.asymmetricKeyType !== POST_QUANTUM_ALGORITHM) return false
    return verify(null, signedBytes({ context, payload }), key, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

export function getTokenRefreshPayload({ token, signedAt }: { token: string; signedAt: number }): string {
  return `${signedAt}\n${hash('sha256', token)}`
}
