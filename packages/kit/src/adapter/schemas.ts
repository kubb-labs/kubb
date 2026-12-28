import { createRenamer, escapePointerToken, isReference, pascalCase, readPointer, SCHEMA_REF_PREFIX } from '@internals/utils'
import { ast } from '@kubb/ast'
import type { ParseSchema, SchemaNames, SchemaRule, SchemaRuleContext } from './schemaRule.ts'

type SchemaPlace = {
  name: string
  /**
   * Where the schema is in the spec, such as `#/components/schemas/Pet`. Kubb then shows the line of a problem.
   */
  pointer?: string
}

type NamedSchema = SchemaPlace & {
  /**
   * A schema of the spec, in the form the `rules` of the adapter read.
   */
  schema: unknown
  node?: undefined
}

type NamedNode = SchemaPlace & {
  /**
   * A node the adapter made with `ast.factory`.
   */
  node: ast.SchemaNode
  schema?: undefined
}

/**
 * Collects the schemas of a spec. The `rules` of the adapter turn each schema into a node.
 *
 * @experimental It can change in a minor release.
 */
export type AdapterSchemas = {
  /**
   * Adds a schema to the tree under `name` and returns a reference to it. Pass a schema of the spec as `schema`, or a node
   * as `node`. A taken name gets a number.
   *
   * A `$ref` to an added schema becomes a reference to it. A `$ref` to any other place is read where it is used. Kubb
   * converts the schemas when `parse` of the adapter returns, or when `schema` of a returned reference is read, so add
   * every named schema before that.
   *
   * @example
   * ```ts
   * const payload = schemas.add({ name: 'LightMeasured', schema: message.payload })
   * ```
   */
  add(options: NamedSchema | NamedNode): ast.SchemaNode
  /**
   * Turns a schema of the spec into a `SchemaNode` for the place it is used, such as a parameter. `name` is the start of
   * the name of an enum in it.
   */
  parse: ParseSchema
}

type SchemasOptions = { document: unknown; rules?: ReadonlyArray<SchemaRule> }

class Schemas implements AdapterSchemas, SchemaNames {
  readonly #document: unknown
  readonly #rules: ReadonlyArray<SchemaRule>
  // Where each named schema is in the spec, by its name.
  readonly #pointers = new Map<string, string>()
  readonly #renamer = createRenamer()
  // The names of each schema, by the schema itself and by its pointer. Each holds the name that was asked for and the name it got.
  readonly #names = new Map<unknown, Map<string, string>>()
  // What `#findNames` found for each `$ref`, until a name is added.
  readonly #found = new Map<string, Map<string, string> | undefined>()
  readonly #nodes = new Map<string, ast.SchemaNode>()
  readonly #queue: Array<NamedSchema | NamedNode> = []

  constructor({ document, rules = [] }: SchemasOptions) {
    this.#document = document
    this.#rules = rules
  }

  // Arrow properties, so an adapter can destructure `schemas`.
  add: AdapterSchemas['add'] = (entry) => {
    const target = this.#claim(entry)
    const ref = ast.factory.createSchema({
      type: 'ref',
      name: target,
      ref: `${SCHEMA_REF_PREFIX}${escapePointerToken(target).replaceAll('%', '%25')}`,
    })

    // Read late, so the schema is converted with every name that was added by then.
    return Object.defineProperty(ref, 'schema', { enumerable: true, get: () => this.#convert().get(target) })
  }

  parse: ParseSchema = (entry) => this.#next(entry, 0)

  get($ref: string): string | undefined {
    const base = ast.ref.getName($ref)
    const names = this.#findNames($ref)
    const name = names?.get(base) ?? names?.values().next().value

    return name === base ? undefined : name
  }

  getRef(name: string): string | undefined {
    return this.#pointers.get(name)
  }

  has($ref: string): boolean {
    return !!this.#findNames($ref)
  }

  /**
   * Lists the named schemas, each after the ones it refers to, so a generated file declares a schema before its first use.
   * It leaves out the `replaced` names: the schemas the adapter returned itself.
   */
  finish(replaced: Iterable<string> = []): Array<ast.SchemaNode> {
    const nodes = this.#convert()
    for (const rule of this.#rules) rule.finish?.()
    const sorted: Array<ast.SchemaNode> = []
    const visited = new Set(replaced)
    const visit = (name: string): void => {
      const node = nodes.get(name)
      if (!node || visited.has(name)) return
      visited.add(name)
      for (const target of ast.graph.getRefNames(node)) visit(target)
      sorted.push(node)
    }
    for (const name of nodes.keys()) visit(name)

    return sorted
  }

  // Converts the schema of `entry` with the first rule from `index` on that matches. `next` of that rule goes on with the rules after it.
  // This runs once per schema of the spec, so it takes two arguments instead of one more object.
  #next(entry: Parameters<ParseSchema>[0], index: number): ast.SchemaNode {
    const rules = this.#rules
    const { schema, name, pointer } = entry
    let at = index
    const context: SchemaRuleContext = {
      schema,
      name,
      pointer,
      names: this,
      parse: this.parse,
      next: (changed = schema) => this.#next(changed === schema ? entry : { schema: changed, name, pointer }, at + 1),
    }

    for (; at < rules.length; at++) {
      const rule = rules[at]!
      if (rule.match(context)) return rule.convert(context)
    }

    throw new Error(`No rule reads the schema${name ? ` \`${name}\`` : ''}. Add a rule for it to \`rules\` of the adapter.`)
  }

  // The names of the schema at `$ref`, or of the schema an alias there ends at, like `document.entries` reads it.
  #findNames(ref: string): Map<string, string> | undefined {
    if (this.#found.has(ref)) return this.#found.get(ref)

    const seen = new Set([ref])
    let $ref = ref
    let target = readPointer(this.#document, $ref)
    while (!this.#names.has($ref) && isReference(target) && Object.keys(target).length === 1 && !seen.has(target.$ref)) {
      $ref = target.$ref
      seen.add($ref)
      target = readPointer(this.#document, $ref)
    }
    const names = this.#names.get($ref) ?? this.#names.get(target)
    this.#found.set(ref, names)

    return names
  }

  #claim(entry: NamedSchema | NamedNode): string {
    const source = entry.node ?? entry.schema
    // Only an object is one schema of the spec: `true` or an empty value is the same value everywhere.
    const keys = [source && typeof source === 'object' ? source : undefined, entry.pointer].filter((key) => key !== undefined)
    const names = keys.map((key) => this.#names.get(key)).find(Boolean) ?? new Map<string, string>()
    for (const key of keys) this.#names.set(key, names)
    this.#found.clear()
    const taken = names.get(entry.name)
    if (taken) return taken

    const target = this.#renamer.assign({ name: entry.name, emits: pascalCase })
    names.set(entry.name, target)
    this.#queue.push({ ...entry, name: target })
    if (entry.pointer) this.#pointers.set(target, entry.pointer)

    return target
  }

  #convert(): ReadonlyMap<string, ast.SchemaNode> {
    for (let entry = this.#queue.shift(); entry; entry = this.#queue.shift()) {
      const { name, pointer } = entry
      const node = entry.node ?? this.parse({ schema: entry.schema, name, pointer })
      this.#nodes.set(name, { ...node, name, ...(pointer && { pointer }) })
    }

    return this.#nodes
  }
}

/**
 * Creates the `schemas` an adapter gets in `parse`, to try the `rules` of an adapter on their own.
 *
 * @example
 * ```ts
 * const schemas = createSchemas({ document, rules })
 * const node = schemas.parse({ schema: { column: 'int' } })
 * ```
 *
 * @experimental It can change in a minor release.
 */
export function createSchemas(options: SchemasOptions): Schemas {
  return new Schemas(options)
}
