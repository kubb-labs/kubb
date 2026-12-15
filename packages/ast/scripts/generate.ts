// `pnpm --filter @kubb/ast generate`: writes the node types, src/nodes/generated.ts, from the AST's JSON
// Schema, schema.json, which is their source of truth. `src/nodes/generated.test.ts` fails when the
// file differs from what the schema gives.
//
// The schema keeps to a small idiom, which this reads and refuses to go beyond:
// - a definition is an object (its `allOf` names the definitions it extends), a union (`anyOf`), a
//   list of literals (`enum`), or an array (`items`);
// - a property is a `$ref`, a `const`, an `enum`, an `anyOf`, one or more of the JSON types, an array,
//   an object of its own (`properties`), a map (`additionalProperties`), `{}` for any value, or `false`
//   for none.
// `tsType` replaces the TypeScript written for a schema that JSON Schema can't state as precisely, such
// as a template literal, and `tsGenerics` gives a definition its type parameters.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { format } from 'oxfmt'
import fmtConfig from '../../../oxfmt.config.ts'

type Schema = { [keyword: string]: unknown }

const root = path.resolve(import.meta.dirname, '..')
export const schemaPath = path.join(root, 'schema.json')
export const outputPath = path.join(root, 'src', 'nodes', 'generated.ts')

// Keywords that describe a schema without constraining its type.
const annotations = new Set(['description', 'deprecated', 'title'])

function comment(text: unknown): string {
  if (typeof text !== 'string' || !text) return ''
  const lines = text.split('\n')
  if (lines.length === 1) return `/** ${text} */\n`
  return `/**\n${lines.map((line) => (line ? ` * ${line}` : ' *')).join('\n')}\n */\n`
}

function literal(value: unknown): string {
  return typeof value === 'string' ? `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'` : String(value)
}

function refName(schema: Schema): string {
  const match = /^#\/\$defs\/(\w+)$/.exec(String(schema.$ref))
  if (!match) throw new Error(`A $ref outside $defs: ${JSON.stringify(schema)}`)
  return match[1]!
}

function union(members: Array<string>): string {
  return members.map((member) => (/[&=]/.test(member) && !/^\(.*\)$/.test(member) ? `(${member})` : member)).join(' | ')
}

const jsonTypes: Record<string, string> = { string: 'string', number: 'number', integer: 'number', boolean: 'boolean', null: 'null' }

function type(schema: Schema | boolean): string {
  if (schema === false) return 'never'
  if (schema === true) return 'unknown'
  if (typeof schema.tsType === 'string') return schema.tsType
  if (schema.$ref !== undefined) return refName(schema)
  if ('const' in schema) return literal(schema.const)
  if (Array.isArray(schema.enum)) return union(schema.enum.map(literal))
  if (Array.isArray(schema.anyOf)) return union((schema.anyOf as Array<Schema>).map(type))
  if (Array.isArray(schema.type)) return union(schema.type.map((name) => jsonTypes[name as string]!))
  if (typeof schema.type === 'string' && schema.type in jsonTypes) return jsonTypes[schema.type]!
  if (schema.type === 'array') return `Array<${type(schema.items as Schema)}>`
  if (schema.type === 'object' && schema.properties) return objectType(schema)
  if (schema.type === 'object' && schema.additionalProperties !== undefined) return `Record<string, ${type(schema.additionalProperties as Schema)}>`
  if (Object.keys(schema).every((keyword) => annotations.has(keyword))) return 'unknown'
  throw new Error(`A schema outside the idiom: ${JSON.stringify(schema)}`)
}

/** An object type, one member per line after its comment, or on one line when no member has one. */
function objectType(schema: Schema): string {
  const required = new Set((schema.required as Array<string> | undefined) ?? [])
  const properties = Object.entries(schema.properties as Record<string, Schema | boolean>)
  const members = properties.map(([name, property]) => `${name}${required.has(name) ? '' : '?'}: ${type(property)}`)
  const documented = properties.some(([, property]) => typeof property === 'object' && property.description)
  if (!documented) return `{ ${members.join('; ')} }`

  const lines = properties.map(([, property], index) => `${typeof property === 'object' ? comment(property.description) : ''}${members[index]}`)
  return `{\n${lines.join('\n')}\n}`
}

function definition(name: string, schema: Schema): string {
  const generics = typeof schema.tsGenerics === 'string' ? `<${schema.tsGenerics}>` : ''
  const bases = ((schema.allOf as Array<Schema> | undefined) ?? []).map(refName)
  const body = schema.allOf ? [...bases, ...(schema.properties ? [objectType(schema)] : [])].join(' & ') : type(schema)
  return `${comment(schema.description)}export type ${name}${generics} = ${body}`
}

/** The TypeScript of every definition in the schema, formatted as the repository formats its code. */
export async function render(): Promise<string> {
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Schema
  const defs = Object.entries(schema.$defs as Record<string, Schema>)
  const header = '// Generated from schema.json by `pnpm --filter @kubb/ast generate`. Edit the schema, not this file.'
  const source = [header, ...defs.map(([name, def]) => definition(name, def))].join('\n\n')

  const { ignorePatterns: _ignore, overrides: _overrides, ...options } = fmtConfig
  const { code, errors } = await format(outputPath, source, options)
  if (errors.length) throw new Error(`The generated types do not parse: ${errors.map((error) => error.message).join('; ')}`)
  return code
}

if (import.meta.main) {
  writeFileSync(outputPath, await render())
}
