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

  it('follows a long chain of refs', () => {
    const chain = Object.fromEntries(Array.from({ length: 10_000 }, (_, index) => [`c${index}`, { $ref: `#/c${index + 1}` }]))

    expect(createDocument({ ...chain, c10000: 'end' }).resolve('#/c0')).toStrictEqual({ name: 'c10000', pointer: '#/c10000', value: 'end' })
  })

  it('decodes a percent escape in a ref, also next to a key that matches it as written', () => {
    expect(createDocument({ A: 'decoded', '%41': 'literal' }).resolve('#/%41')?.value).toBe('decoded')
  })

  it.each(['', '100%', '%41', 'a b', 'a/b'])('resolves the pointer entries gives the key "%s"', (key) => {
    const named = createDocument({ channels: { [key]: { address: 'x' }, A: { address: 'other' } } })
    const pointer = named.entries('#/channels')[0]!.pointer

    expect(named.resolve(pointer)).toMatchObject({ pointer, value: { address: 'x' } })
  })

  it.each(['#/nope', '#/loop', './other.yaml'])('throws KUBB_REF_NOT_FOUND for %s outside a build', (ref) => {
    expect(() => document.resolve(ref)).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: 'KUBB_REF_NOT_FOUND' }) }))
  })

  it.each(['https://user:secret@example.com/a.yaml?token=secret', './a.yaml?token=secret#/Pet'])('hides the token in %s', (ref) => {
    const reported: Array<Diagnostic> = []
    Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => document.resolve(ref),
    )

    expect(reported).toHaveLength(1)
    expect(JSON.stringify(reported)).not.toContain('secret')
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

  it('follows a ref in the middle of a path', () => {
    const nested = createDocument({
      channels: { signup: { $ref: '#/components/channels/signup' } },
      components: { channels: { signup: { messages: { created: { payload: 1 } } } } },
    })
    const pointer = '#/components/channels/signup/messages/created'

    expect(nested.resolve('#/channels/signup/messages/created')).toStrictEqual({ name: 'created', pointer, value: { payload: 1 } })
    expect(nested.entries('#/channels/signup/messages')).toStrictEqual([{ key: 'created', name: 'created', pointer, value: { payload: 1 } }])
  })

  it('returns no entries for a map the spec does not have', () => {
    expect(document.entries('#/messages')).toStrictEqual([])
  })
})
