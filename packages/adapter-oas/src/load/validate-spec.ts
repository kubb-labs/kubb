import { compileErrors, validate } from '@readme/openapi-parser'
import type { APIDocument } from '@readme/openapi-parser'
import type { Document } from '../model/document.ts'

/** One validation problem, with the JSON pointer it sits at and, for a broken reference, the `$ref` itself. */
export type SpecError = { message: string; pointer?: string; ref?: string }

export type ValidationErrors = { errors: Array<SpecError>; additionalErrors: number }

export type WorkerResult = { valid: true } | ({ valid: false; message: string } & ValidationErrors) | { thrown: string }

// With code frames off, a schema error opens with its JSON pointer: `/paths/~1pets/get/responses must be object`.
const SCHEMA_ERROR_POINTER = /^(\/\S+) /
// A broken local reference names its target: `Missing $ref pointer "#/components/schemas/Pet". ...`.
const MISSING_REF = /^Missing \$ref pointer "(#[^"]*)"/

function toSpecError(message: string): SpecError {
  const ref = MISSING_REF.exec(message)?.[1]
  if (ref) return { message, pointer: ref, ref }
  const pointer = SCHEMA_ERROR_POINTER.exec(message)?.[1]
  return pointer ? { message, pointer: `#${pointer}` } : { message }
}

/** Checks `document` with `@readme/openapi-parser`. It dereferences `document` in place, so pass a copy. */
export async function validateSpec(document: Document): Promise<WorkerResult> {
  try {
    const result = await validate(document as APIDocument, { validate: { errors: { colorize: false, codeFrames: false } } })
    return result.valid
      ? { valid: true }
      : {
          valid: false,
          message: compileErrors(result),
          errors: result.errors.map(({ message }) => toSpecError(message)),
          additionalErrors: result.additionalErrors,
        }
  } catch (error) {
    // No `@internals/utils` here: the worker runs this file without the workspace build.
    return { thrown: error instanceof Error ? error.message : String(error) }
  }
}
