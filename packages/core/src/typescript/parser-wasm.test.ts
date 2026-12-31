import process from 'node:process'
import { expect, test } from 'vitest'
import loadWasm from './parser-wasm.ts'

test('names the platform and the package to install when the WebAssembly build is missing', () => {
  const missing = () => {
    throw new Error('Cannot find module')
  }

  expect(() => loadWasm(missing)).toThrow(
    new RegExp(`no native binary for ${process.platform}-${process.arch}\\. Install @yuku-toolchain/wasm@\\d+\\.\\d+\\.\\d+ to run`),
  )
})
