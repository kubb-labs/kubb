#!/usr/bin/env node

// Checked before the import, since an older Node.js cannot parse the bundles and fails with a syntax error. Matches `engines`.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || major === 25 || (major === 24 && minor < 11)) {
  console.error(`Kubb v6 needs Node.js 24.11 or later, or 26 or later. This is Node.js ${process.versions.node}.`)
  process.exit(1)
}

// Mapping 35 bundles costs 10 to 30 ms per run, so only debug runs pay for readable stack traces.
if (['1', 'true'].includes(process.env.KUBB_DEBUG ?? '')) process.setSourceMapsEnabled?.(true)

try {
  const { run } = await import('../dist/index.js')
  await run(process.argv.slice(2))
} catch (err) {
  // The `onErrorCommand` hook already printed an argument error, which arrives as an AggregateError.
  if (!(err instanceof AggregateError)) console.error(err)
  process.exit(1)
}
