import { describe, expect, it } from 'vitest'
import { parseReporters } from './generate.ts'
import { parseReporter } from './validate.ts'

describe('kubb generate --reporter', () => {
  it('accepts several reporters', () => {
    expect(parseReporters('cli, json')).toStrictEqual(['cli', 'json'])
  })

  it('names the choices when a name is unknown', () => {
    expect(() => parseReporters('agent')).toThrow('must be one of cli, json, file, html (got "agent")')
  })
})

describe('kubb validate --reporter', () => {
  it.each(['cli', 'json'])('accepts %s', (name) => {
    expect(parseReporter(` ${name} `)).toBe(name)
  })

  it('rejects a reporter only generate has', () => {
    expect(() => parseReporter('html')).toThrow('must be one of cli, json (got "html")')
  })
})
