#!/usr/bin/env node

// Mapping 35 bundles costs 10 to 30 ms per run, so only debug runs pay for readable stack traces.
if (['1', 'true'].includes(process.env.KUBB_DEBUG ?? '')) process.setSourceMapsEnabled?.(true)

try {
  // Nothing changed since the last up-to-date run: answer from the file stats and leave the CLI unloaded.
  const { skipUpToDate } = await import('../dist/stamp.js')
  if (!skipUpToDate()) {
    const { run } = await import('../dist/index.js')
    await run(process.argv.slice(2))
  }
} catch (err) {
  // The `onErrorCommand` hook already printed an argument error, which arrives as an AggregateError.
  if (!(err instanceof AggregateError)) console.error(err)
  process.exit(1)
}
