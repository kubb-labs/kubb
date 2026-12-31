import { parse, type ProgramStatement } from '@kubb/core/parser'

/**
 * The names `text` declares at its top level, looking through `export`, each with the offset where the name starts.
 * Empty when `text` does not parse.
 */
export function findDeclarations(text: string): Array<{ name: string; offset: number }> {
  try {
    return parse(text, { lang: 'ts', sourceType: 'module' }).program.body.flatMap((statement) =>
      declaredIds(statement).map((id) => ({ name: id.name, offset: id.start })),
    )
  } catch {
    return []
  }
}

function declaredIds(statement: ProgramStatement): Array<{ name: string; start: number }> {
  const node = 'declaration' in statement && statement.declaration ? statement.declaration : statement
  const ids: Array<unknown> = 'declarations' in node ? node.declarations.map((item) => item.id) : ['id' in node ? node.id : null]
  return ids.filter(isIdentifier)
}

const isIdentifier = (node: unknown): node is { name: string; start: number } =>
  typeof node === 'object' && node !== null && 'name' in node && typeof node.name === 'string'
