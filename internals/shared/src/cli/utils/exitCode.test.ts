import { Diagnostics } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { exitCodeOf } from './exitCode.ts'

describe('exitCodeOf', () => {
  it('returns 2 for an invalid argument', () => {
    const error = new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message: 'Pass an id.' })

    expect(exitCodeOf(error)).toBe(2)
  })

  it('returns 2 for an invalid argument wrapped in another error', () => {
    const cause = new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message: 'Pass an id.' })

    expect(exitCodeOf(new Error('Add failed', { cause }))).toBe(2)
  })

  it('returns 1 for any other diagnostic', () => {
    const error = new Diagnostics.Error({ code: Diagnostics.code.configNotFound, severity: 'error', message: 'No kubb.config.ts found.' })

    expect(exitCodeOf(error)).toBe(1)
  })

  it('returns 1 for an uncoded error', () => {
    expect(exitCodeOf(new Error('offline'))).toBe(1)
  })
})
