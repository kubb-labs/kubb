import { type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createDocument } from './document.ts'

const document = createDocument({
  channels: { 'a/b': { address: 'x' }, first: { $ref: '#/channels/second' }, second: { $ref: '#/channels/a~1b' }, gone: { $ref: '#/nope' } },
  loop: { $ref: '#/loop' },
})

describe('createDocument', () => {
  it('follows a chain of refs to the value and its pointer', () => {
    expect(document.resolve('#/channels/first')).toStrictEqual({ name: 'a/b', pointer: '#/channels/a~1b', value: { address: 'x' } })
  })

  it.each(['#/nope', '#/loop', './other.yaml'])('throws KUBB_REF_NOT_FOUND for %s outside a build', (ref) => {
    expect(() => document.resolve(ref)).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: 'KUBB_REF_NOT_FOUND' }) }))
  })

  it('lists a map with its refs followed, and reports and skips an item without a target inside a build', () => {
    const reported: Array<Diagnostic> = []
    const entries = Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => document.entries('#/channels'),
    )

    expect(entries.map(({ key, pointer }) => [key, pointer])).toStrictEqual([
      ['a/b', '#/channels/a~1b'],
      ['first', '#/channels/a~1b'],
      ['second', '#/channels/a~1b'],
    ])
    expect(reported).toMatchObject([{ code: 'KUBB_REF_NOT_FOUND', location: { pointer: '#/nope' } }])
  })

  it('returns no entries for a map the spec does not have', () => {
    expect(document.entries('#/messages')).toStrictEqual([])
  })
})
