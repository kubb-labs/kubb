import { describe, expect, it } from 'vitest'
import { generationHookTypes, kubbEventTypes } from './kubbEvents.ts'
import type { GenerationHookPayloads, GenerationHookType } from './kubbEvents.ts'
import { toKubbEvent } from './toKubbEvent.ts'

describe('toKubbEvent', () => {
  it('turns a step event into the generic one that names its step', () => {
    expect(toKubbEvent({ type: 'kubb:format:start', data: [] })).toStrictEqual({ type: 'kubb:step:start', data: { step: 'format' } })
    expect(toKubbEvent({ type: 'kubb:files:processing:end', data: [{ total: 3, unchanged: 1 }] })).toStrictEqual({
      type: 'kubb:step:end',
      data: { step: 'files', total: 3, unchanged: 1 },
    })
  })

  it('turns a plugin and a command into an action', () => {
    expect(toKubbEvent({ type: 'kubb:plugin:end', data: [{ plugin: { name: 'plugin-ts' }, duration: 12, success: true }] })).toStrictEqual({
      type: 'kubb:action:end',
      data: { id: 'plugin:plugin-ts', kind: 'plugin', step: 'plugins', name: 'plugin-ts', duration: 12, success: true },
    })
    expect(toKubbEvent({ type: 'kubb:command:line', data: [{ id: '1', line: 'done' }] })).toStrictEqual({
      type: 'kubb:action:output',
      data: { id: '1', line: 'done' },
    })
  })

  it('turns each message into one with its level', () => {
    expect(toKubbEvent({ type: 'kubb:warn', data: [{ message: 'Careful', info: 'pet.ts' }] })).toStrictEqual({
      type: 'kubb:message',
      data: { level: 'warn', message: 'Careful', info: 'pet.ts' },
    })
  })

  it('renames the start of a run', () => {
    expect(toKubbEvent({ type: 'kubb:generation:start', data: [{ name: 'petStore', plugins: 2 }] })).toStrictEqual({
      type: 'kubb:start',
      data: { command: 'generate', name: 'petStore', plugins: 2 },
    })
  })

  it('sends no event for a hook the other events cover', () => {
    expect(toKubbEvent({ type: 'kubb:lifecycle:start', data: [] })).toBeNull()
    expect(toKubbEvent({ type: 'kubb:generation:end', data: [] })).toBeNull()
  })

  it('unwraps a diagnostic', () => {
    const diagnostic = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition.' }

    expect(toKubbEvent({ type: 'kubb:diagnostic', data: [diagnostic] })).toStrictEqual({ type: 'kubb:diagnostic', data: diagnostic })
  })

  it('turns every hook into a listed event name or into no event', () => {
    const names: ReadonlyArray<string> = kubbEventTypes
    // Enough of a payload for every hook to read.
    const data = [{ plugin: { name: 'a' }, files: [], message: 'm' }] as unknown as GenerationHookPayloads[GenerationHookType]

    for (const type of generationHookTypes) {
      const event = toKubbEvent({ type, data })

      expect(event === null || names.includes(event.type), type).toBe(true)
    }
  })
})
