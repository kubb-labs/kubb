import { parentPort, workerData } from 'node:worker_threads'
import type { Document } from './document.ts'
import { validateSpec } from './validate-spec.ts'

// Started by `validateDocumentInWorker`. `workerData` is a structured clone, so `validate` can dereference it in place.
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- A worker thread's port takes no target origin.
parentPort?.postMessage(await validateSpec(workerData as Document))
