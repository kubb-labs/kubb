#!/usr/bin/env node

// Mapping 35 bundles costs 10 to 30 ms per run, so only debug runs pay for readable stack traces.
if (['1', 'true'].includes(process.env.KUBB_DEBUG ?? '')) process.setSourceMapsEnabled?.(true)

try {
  const { run } = await import('../dist/index.js')
  await run(process.argv.slice(2))
} catch (err) {
  // `run` prints a command's error itself and sets the exit code, so only a CLI that fails to load lands here.
  console.error(err)
  process.exit(1)
}
