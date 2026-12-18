import { describe, expect, it } from 'vitest'
import { redactUrl } from './url.ts'

describe('redactUrl', () => {
  it('drops the query string and fragment', () => {
    expect(redactUrl('https://bucket.s3.amazonaws.com/specs/openapi.yaml?X-Amz-Signature=abc&X-Amz-Expires=300#top')).toBe(
      'https://bucket.s3.amazonaws.com/specs/openapi.yaml',
    )
  })

  it('drops credentials', () => {
    expect(redactUrl('https://user:pass@example.com/openapi.json')).toBe('https://example.com/openapi.json')
  })

  it('drops the credentials and query of a git input, and keeps its ref and path', () => {
    expect(redactUrl('git+https://user:token@github.com/acme/specs.git?a=b#main:openapi.yaml')).toBe('git+https://github.com/acme/specs.git#main:openapi.yaml')
  })

  it('returns a path or non-http value as-is', () => {
    expect(redactUrl('./openapi.yaml')).toBe('./openapi.yaml')
    expect(redactUrl('C:\\specs\\openapi.yaml')).toBe('C:\\specs\\openapi.yaml')
  })
})
