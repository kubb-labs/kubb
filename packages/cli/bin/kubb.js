#!/usr/bin/env node

import module from 'node:module'

// Checked before the import, since an older Node.js cannot parse the bundles and fails with a syntax error. Matches `engines`.
// parseInt drops a suffix, as in `26.15.0-nightly`.
const [major, minor, patch] = process.versions.node.split('.').map((part) => Number.parseInt(part, 10))
if (major < 24) {
  console.error(`Kubb v6 needs Node.js 24 or later. This is Node.js ${process.versions.node}.`)
  process.exit(1)
}
// Node.js 26.0.0 to 26.15.0 have CVE-2026-143945, a JSON.parse flaw that can run remote code from a crafted spec.
// Bun and Deno report a Node.js version they only emulate, so the check skips them.
const isNode = !process.versions.bun && !process.versions.deno
if (isNode && major === 26 && (minor < 15 || (minor === 15 && patch < 1))) {
  console.error(`Kubb does not run on Node.js ${process.versions.node}, which has CVE-2026-143945. Update to Node.js 26.15.1 or later.`)
  process.exit(1)
}

// Mapping 35 bundles costs 10 to 30 ms per run, so only debug runs pay for readable stack traces.
if (['1', 'true'].includes(process.env.KUBB_DEBUG ?? '')) process.setSourceMapsEnabled?.(true)

// Node.js keeps the compiled bundles in the temp folder, so the next run skips that work. Older Bun and Deno versions lack this function.
module.enableCompileCache?.()

try {
  const { run } = await import('../dist/index.js')
  await run(process.argv.slice(2))
} catch (err) {
  console.error(err)
  process.exit(1)
}
