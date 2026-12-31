import { Diagnostics } from '../../index.ts'
import { describe, expect, it } from 'vitest'
import { exitCodeOf } from './exit-code-of.ts'

describe('exitCodeOf', () => {
  it('returns 2 for an invalid argument wrapped in another error', () => {
    const cause = new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message: 'Pass an id.' })

    expect(exitCodeOf(new Error('Add failed', { cause }))).toBe(2)
  })

  it('returns 1 for any other diagnostic', () => {
    const error = new Diagnostics.Error({ code: Diagnostics.code.configNotFound, severity: 'error', message: 'No kubb.config.ts found.' })

    expect(exitCodeOf(error)).toBe(1)
  })
})
