import { download } from '@internals/utils'
import type { Transport } from './types.ts'

/**
 * The default transport, on `node:http` and `node:https`. It stops after 30 seconds without data or 50 MB.
 */
export const nodeTransport: Transport = {
  guarded: true,
  fetch(url, init) {
    return download({ url, ...init })
  },
}
