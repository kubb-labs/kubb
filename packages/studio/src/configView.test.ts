import { describe, expect, it } from 'vitest'
import { reportedInput } from './configView.ts'

describe('reportedInput', () => {
  it.each([
    ['a file path as it is', './openapi.yaml', './openapi.yaml'],
    ['a URL without its user name and password', 'https://user:secret@example.com/openapi.yaml', 'https://example.com/openapi.yaml'],
    [
      'a URL without query parameters that may hold a credential',
      'https://example.com/openapi.yaml?token=1&api_key=2&X-Amz-Signature=3&code=4&version=5',
      'https://example.com/openapi.yaml?version=5',
    ],
    ['a URL without its fragment', 'https://example.com/openapi.yaml#access_token=1', 'https://example.com/openapi.yaml'],
    [
      'a git URL without its password, but with the ref and path',
      'git+https://user:secret@example.com/api.git#main:openapi.yaml',
      'git+https://example.com/api.git#main:openapi.yaml',
    ],
    ['a scp-style git input as it is', 'git+git@example.com:acme/api.git#main:openapi.yaml', 'git+git@example.com:acme/api.git#main:openapi.yaml'],
  ])('reports %s', (_label, input, expected) => {
    expect(reportedInput(input)).toBe(expected)
  })

  it.each([
    ['inline content', 'openapi: 3.1.0\ninfo:\n  title: Pets\n'],
    ['a parsed object', { openapi: '3.1.0' }],
  ])('reports nothing for %s', (_label, input) => {
    expect(reportedInput(input)).toBeUndefined()
  })
})
