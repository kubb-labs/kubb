import { EventEmitter } from 'node:events'
import * as prompts from '@clack/prompts'
import { describe, expect, it, vi } from 'vitest'
import { CTRL_C, type KeyInput, createKeyListener } from './keys.ts'

function createInput(isTTY: boolean) {
  return Object.assign(new EventEmitter(), {
    isTTY,
    setRawMode: vi.fn(),
    resume: vi.fn(),
    pause: vi.fn(),
    setEncoding: vi.fn(),
  })
}

describe('createKeyListener', () => {
  it('re-arms through arm and restore taken off the listener, as watch mode calls them after a rebuild', () => {
    const input = createInput(true)
    const listener = createKeyListener({ keys: {}, input: input as unknown as KeyInput })
    const { arm, restore } = listener!
    input.setRawMode.mockClear()

    expect(() => arm()).not.toThrow()
    expect(input.setRawMode).toHaveBeenLastCalledWith(true)
    expect(() => restore()).not.toThrow()
    expect(input.setRawMode).toHaveBeenLastCalledWith(false)
  })

  it('returns undefined without a TTY', () => {
    expect(createKeyListener({ keys: {}, input: createInput(false) as unknown as KeyInput })).toBeUndefined()
  })

  it('calls the handler of each key, re-arms raw mode, and restores the terminal and the clack Ctrl+C alias once', () => {
    const input = createInput(true)
    const rebuild = vi.fn()
    const quit = vi.fn()
    const alias = prompts.settings.aliases.get(CTRL_C)

    const listener = createKeyListener({ keys: { r: rebuild, [CTRL_C]: quit }, input: input as unknown as KeyInput })
    expect(input.setRawMode).toHaveBeenLastCalledWith(true)
    // A spinner would otherwise exit the process on Ctrl+C before the caller can clean up.
    expect(prompts.settings.aliases.has(CTRL_C)).toBe(false)

    input.emit('data', 'r\n')
    expect(rebuild).toHaveBeenCalledOnce()
    input.emit('data', CTRL_C)
    expect(quit).toHaveBeenCalledOnce()

    listener?.restore()
    listener?.restore()
    expect(input.setRawMode).toHaveBeenLastCalledWith(false)
    expect(input.pause).toHaveBeenCalledOnce()
    expect(prompts.settings.aliases.get(CTRL_C)).toBe(alias)
    input.emit('data', 'r')
    expect(rebuild).toHaveBeenCalledOnce()

    // Arming after a restore does nothing, so a late spinner cannot take the terminal back.
    listener?.arm()
    expect(input.setRawMode).toHaveBeenLastCalledWith(false)
  })
})
