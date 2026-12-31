import { describe, expect, it } from 'vitest'
import { createInput } from './input.ts'

describe('createInput', () => {
  it('keeps the defaults when a field is passed as undefined', () => {
    expect(createInput({ schemas: undefined, operations: undefined, meta: undefined })).toStrictEqual({ kind: 'Input', schemas: [], operations: [], meta: {} })
  })
})
