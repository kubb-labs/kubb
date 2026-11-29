import { download } from '@internals/utils'
import type { Transport } from './types.ts'

/**
 * The default transport, on `node:http` and `node:https`. It stops after 30 seconds without data.
 */
export const nodeTransport: Transport = {
  guarded: true,
  fetch(url, init) {
    return download({ url, ...init })
  },
}
