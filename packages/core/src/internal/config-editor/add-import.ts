import { getPosition, type Quote } from './source-text.ts'
import { isImportStatement, moduleKinds, type ParsedConfig } from './parsed-config.ts'

/** Adds the import after the last one, matching its semicolon style. */
export function addImport({
  source,
  parsed,
  importNames,
  moduleSpecifier,
  quote,
}: {
  source: string
  parsed: ParsedConfig
  importNames: Array<string>
  moduleSpecifier: string
  quote: Quote
}): string {
  const lastImport = parsed.program.body.findLast((node) => isImportStatement(node, parsed.kind))
  const afterLine = lastImport ? getPosition(source, lastImport.end).line : 0
  const lines = source.split('\n')

  const semicolon = afterLine > 0 && lines[afterLine - 1]?.trimEnd().endsWith(';') ? ';' : ''
  const specifier = `${quote}${moduleSpecifier}${quote}`
  const statement =
    parsed.kind === moduleKinds.esm ? `import { ${importNames.join(', ')} } from ${specifier}` : `const { ${importNames.join(', ')} } = require(${specifier})`

  lines.splice(afterLine, 0, `${statement}${semicolon}`)
  if (afterLine === 0) lines.splice(1, 0, '')

  return lines.join('\n')
}
