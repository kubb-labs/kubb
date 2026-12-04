import { describe, expect, it } from 'vitest'
import { parseReporters } from './generate.ts'
import { parseReporter } from './validate.ts'

describe('kubb generate --reporter', () => {
  it('accepts agent with the other reporters', () => {
    expect(parseReporters('cli, agent')).toStrictEqual(['cli', 'agent'])
  })

  it('names agent among the choices when a name is unknown', () => {
    expect(() => parseReporters('llm')).toThrow('must be one of cli, json, file, html, agent (got "llm")')
  })
})

describe('kubb validate --reporter', () => {
  it.each(['cli', 'json', 'agent'])('accepts %s', (name) => {
    expect(parseReporter(` ${name} `)).toBe(name)
  })

  it('rejects a reporter only generate has', () => {
    expect(() => parseReporter('html')).toThrow('must be one of cli, json, agent (got "html")')
  })
})
