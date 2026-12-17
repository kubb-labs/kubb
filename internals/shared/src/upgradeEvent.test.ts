import { describe, expect, it } from 'vitest'
import { currentGenerationEventTypes, deprecatedGenerationEventTypes, generationEventTypes } from './generationEvents.ts'
import { upgradeEvent } from './upgradeEvent.ts'

describe('upgradeEvent', () => {
  it('turns a step event into the generic one that names its step', () => {
    expect(upgradeEvent({ type: 'kubb:format:start', data: [] })).toStrictEqual({ type: 'kubb:step:start', data: { step: 'format' } })
    expect(upgradeEvent({ type: 'kubb:files:processing:end', data: [{ total: 3, unchanged: 1 }] })).toStrictEqual({
      type: 'kubb:step:end',
      data: { step: 'files', total: 3, unchanged: 1 },
    })
  })

  it('turns a plugin and a command into an action', () => {
    expect(upgradeEvent({ type: 'kubb:plugin:end', data: [{ plugin: { name: 'plugin-ts' }, duration: 12, success: true }] })).toStrictEqual({
      type: 'kubb:action:end',
      data: { id: 'plugin:plugin-ts', kind: 'plugin', step: 'plugins', name: 'plugin-ts', duration: 12, success: true },
    })
    expect(upgradeEvent({ type: 'kubb:command:line', data: [{ id: '1', line: 'done' }] })).toStrictEqual({
      type: 'kubb:action:line',
      data: { id: '1', line: 'done' },
    })
  })

  it('turns each message into one with its level', () => {
    expect(upgradeEvent({ type: 'kubb:warn', data: [{ message: 'Careful', info: 'pet.ts' }] })).toStrictEqual({
      type: 'kubb:message',
      data: { level: 'warn', message: 'Careful', info: 'pet.ts' },
    })
  })

  it('keeps the other fields of the event, and moves its envelope to version 2', () => {
    expect(upgradeEvent({ type: 'kubb:lint:end', data: [], version: 1, timestamp: 7, run: { id: 'a' } })).toStrictEqual({
      type: 'kubb:step:end',
      data: { step: 'lint' },
      version: 2,
      timestamp: 7,
      run: { id: 'a' },
    })
  })

  it('renames the start of a run', () => {
    expect(upgradeEvent({ type: 'kubb:generation:start', data: [{ name: 'petStore', plugins: 2 }] })).toStrictEqual({
      type: 'kubb:start',
      data: { command: 'generate', name: 'petStore', plugins: 2 },
    })
  })

  it('drops an event the newer names leave out', () => {
    expect(upgradeEvent({ type: 'kubb:lifecycle:start', data: [] })).toBeNull()
    expect(upgradeEvent({ type: 'kubb:generation:end', data: [] })).toBeNull()
  })

  it('returns an event that already has a newer name as it is', () => {
    const event = { type: 'kubb:step:start', data: { step: 'lint' } }

    expect(upgradeEvent(event)).toBe(event)
  })

  it('unwraps a diagnostic an older runner sends, and returns a newer one as it is', () => {
    const diagnostic = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition.' }
    const newer = { type: 'kubb:diagnostic', data: diagnostic }

    expect(upgradeEvent({ type: 'kubb:diagnostic', data: [diagnostic] })).toStrictEqual(newer)
    expect(upgradeEvent(newer)).toBe(newer)
  })

  it('upgrades every deprecated name to a newer name or drops it', () => {
    const names: ReadonlyArray<string> = currentGenerationEventTypes
    // Enough of a payload for every upgrade to read.
    const data = [{ plugin: { name: 'a' }, files: [], message: 'm' }]

    for (const type of deprecatedGenerationEventTypes) {
      const upgraded = upgradeEvent({ type, data })

      expect(upgraded === null || names.includes(upgraded.type), type).toBe(true)
    }
  })

  it('lists every name a reader accepts, newer and older', () => {
    expect([...generationEventTypes].sort()).toStrictEqual([...currentGenerationEventTypes, ...deprecatedGenerationEventTypes].sort())
    expect(new Set(generationEventTypes).size).toBe(generationEventTypes.length)
  })
})
