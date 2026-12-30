import { parentPort, workerData } from 'node:worker_threads'
import type { Document } from '../model/document.ts'
import { validateSpec } from './validate-spec.ts'

// Started by `validateDocumentInWorker`. `workerData` is a structured clone, so `validate` can dereference it in place.
parentPort?.postMessage(await validateSpec(workerData as Document))
