import type { DiagnosticLocation } from '@kubb/core'
import { Diagnostics } from '@kubb/kit'
import type { Document } from './document.ts'
import type { SpecError, ValidationErrors, WorkerResult } from './validate-spec.ts'

/** Where a validation problem sits in the spec, so the summary can print its line. */
function locationOf({ pointer, ref }: SpecError): DiagnosticLocation | undefined {
  if (!pointer) return undefined
  return ref ? { kind: 'schema', pointer, ref } : { kind: 'document', pointer }
}

/** Reports a validation problem as a `KUBB_INVALID_SPEC` warning, a no-op outside a build. */
function reportInvalidSpec(message: string, location?: DiagnosticLocation): void {
  Diagnostics.report({
    code: Diagnostics.code.invalidSpec,
    severity: 'warning',
    message,
    help: 'Fix the spec, or run `kubb validate` to list every error. Set `validate: false` on the adapter to skip this check.',
    location,
  })
}

/**
 * Validates an OpenAPI document using `@readme/openapi-parser`. Throws with `throwOnError`, otherwise warns.
 *
 * @example
 * ```ts
 * await validateDocument(document)
 * ```
 */
export async function validateDocument(document: Document, { throwOnError = false }: { throwOnError?: boolean | undefined } = {}): Promise<void> {
  // The heaviest dependency in the package, and every config importing `@kubb/adapter-oas` would
  // pay for it even with `validate` off.
  const { validateSpec } = await import('./validate-spec.ts')
  // `validateSpec` dereferences its input in place, so clone to keep the cached document intact.
  const result = await validateSpec(structuredClone(document))
  if (throwOnError) {
    throwResult(result)
    return
  }
  reportResult(result)
}

function throwResult(result: WorkerResult): void {
  if ('valid' in result && result.valid) return
  // The message lists every problem; the location is the first one the summary can place in the spec.
  const located = 'errors' in result ? result.errors.find((error) => error.pointer) : undefined
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidSpec,
    severity: 'error',
    message: 'thrown' in result ? result.thrown : result.message,
    help: 'Fix each problem listed in the spec, then validate again.',
    location: located ? locationOf(located) : undefined,
  })
}

function reportResult(result: WorkerResult): void {
  if ('thrown' in result) {
    reportInvalidSpec(result.thrown)
    return
  }
  if (!result.valid) reportValidationErrors(result)
}

function reportValidationErrors({ errors, additionalErrors }: ValidationErrors): void {
  for (const error of errors) {
    reportInvalidSpec(error.message.replace(/\n.*/s, ''), locationOf(error))
  }
  if (additionalErrors > 0) {
    reportInvalidSpec(`${additionalErrors} more validation errors are not listed.`)
  }
}

// A worker gets its own heap, whose young generation V8 lets grow to tens of megabytes before it
// collects. Validation makes mostly short-lived objects, so a small one frees them sooner at no cost in time.
const VALIDATION_WORKER_LIMITS = { maxYoungGenerationSizeMb: 4 }

/**
 * Validates like {@link validateDocument} without `throwOnError`, but in a worker thread, so the
 * build keeps generating while `@readme/openapi-parser` dereferences and checks the spec. Await the
 * returned promise inside the build's diagnostics scope to report its warnings there. Falls back to
 * validating in place where worker threads are missing, as in edge runtimes.
 */
export async function validateDocumentInWorker(document: Document): Promise<void> {
  let message: WorkerResult
  try {
    const { Worker } = await import('node:worker_threads')
    // Tests run the `.ts` source; the build emits `validate-worker.js` next to the bundle.
    const workerFile = import.meta.url.endsWith('.ts') ? './validate-worker.ts' : './validate-worker.js'
    // `workerData` is a structured clone, so the worker can dereference it without touching the cached document.
    const worker = new Worker(new URL(workerFile, import.meta.url), { workerData: document, resourceLimits: VALIDATION_WORKER_LIMITS })
    message = await new Promise<WorkerResult>((resolve, reject) => {
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', (code) => reject(new Error(`Validation worker exited with code ${code}`)))
    }).finally(() => worker.terminate())
  } catch {
    await validateDocument(document)
    return
  }

  reportResult(message)
}
