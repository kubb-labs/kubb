import { createRenamer, escapePointerToken, isReference, memo, pascalCase, SCHEMA_REF_PREFIX } from '@internals/utils'
import { ast } from '@kubb/ast'
import type { KeywordOptions } from './keywords.ts'
import type { SchemaOptions } from './options.ts'
import { createRefs, type Refs } from './refs.ts'
import { createSchemaParser, type SchemaNames, type SchemaParser, type SchemaParserOptions } from './schemaParser.ts'
import type { SchemaObject } from './types.ts'

type JsonSchema = SchemaObject | boolean

type SchemaPlace = {
  name: string
  /**
   * Where the schema is in the spec, such as `#/components/schemas/Pet`. Kubb then shows the line of a problem.
   */
  pointer?: string
}

type NamedJsonSchema = SchemaPlace & {
  /**
   * A JSON Schema of the spec. An empty value, such as `payload:` in YAML, accepts everything.
   */
  schema: JsonSchema | null
  node?: undefined
}

type NamedNode = SchemaPlace & {
  /**
   * A node the adapter made with `ast.factory`, for a spec without JSON Schemas.
   */
  node: ast.SchemaNode
  schema?: undefined
}

/**
 * Collects the schemas of a spec. It reads `dateType`, `integerType`, `unknownType`, `emptySchemaType` and `enumSuffix` from
 * the resolved options of the adapter, and uses the default for an option the adapter does not have.
 *
 * @experimental It can change in a minor release.
 */
export type AdapterSchemas = {
  /**
   * Adds a schema to the tree under `name` and returns a reference to it. Pass a JSON Schema as `schema`, or a node as
   * `node`. A taken name gets a number. A JSON Schema that is only a `$ref` to a named schema gets no second name.
   *
   * A schema that a `$ref` points to is added on its own when it is in `#/components/schemas`, or in one of the
   * `definitions` of `jsonSchema`.
   *
   * @example
   * ```ts
   * const payload = schemas.add({ name: 'LightMeasured', schema: message.payload })
   * ```
   */
  add(options: NamedJsonSchema | NamedNode): ast.SchemaNode
  /**
   * Turns a JSON Schema into a `SchemaNode` for the place it is used, such as a parameter. `name` is the start of the name of
   * an enum in it.
   */
  parse(options: Partial<SchemaPlace> & { schema: JsonSchema | null }): ast.SchemaNode
}

// An option that is `undefined` must not replace the default.
function pickDefined(options: object): Partial<SchemaOptions> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))
}

/**
 * How a spec writes JSON Schema. Leave out what it does not have.
 *
 * @experimental It can change in a minor release.
 */
export type JsonSchemaOptions = {
  /**
   * Where the spec keeps its named schemas, next to `#/components/schemas`.
   *
   * @example
   * ```ts
   * definitions: ['#/$defs']
   * ```
   */
  definitions?: ReadonlyArray<string>
  /**
   * The keywords the spec adds to JSON Schema.
   */
  keywords?: KeywordOptions
  /**
   * Set it when the spec ignores keywords next to a `$ref`, as JSON Schema does up to draft 7.
   *
   * @default false
   */
  ignoreRefSiblings?: boolean
  /**
   * With `'propagate'`, the adapter sets the discriminator value on the members itself.
   *
   * @default 'preserve'
   */
  discriminatorMode?: SchemaParserOptions['discriminatorMode']
  /**
   * The names the adapter chose itself, by `$ref`. `schemas.add` then keeps every name, and adds no schema on its own.
   */
  names?: SchemaNames
  /**
   * The `$ref` lookup to share, when the adapter made one with `createRefs`.
   */
  refs?: Refs
}

type SchemasOptions = JsonSchemaOptions & { document: object; options: object }

class Schemas implements AdapterSchemas, SchemaNames {
  readonly #refs: Refs
  readonly #parser: SchemaParser
  readonly #hasOwnNames: boolean
  readonly #ignoreRefSiblings: boolean
  readonly #definitions: ReadonlyArray<string>
  readonly #renamer = createRenamer()
  // The names of each schema, by the name that was asked for.
  readonly #names = memo.create<unknown, Map<string, string>>()
  readonly #nodes = new Map<string, ast.SchemaNode>()
  readonly #queue: Array<NamedJsonSchema | NamedNode> = []

  constructor({ document, options, refs = createRefs(document), names, definitions = [], ignoreRefSiblings = false, ...rest }: SchemasOptions) {
    this.#refs = refs
    this.#hasOwnNames = !!names
    this.#ignoreRefSiblings = ignoreRefSiblings
    this.#definitions = [SCHEMA_REF_PREFIX, ...definitions.map((pointer) => `${pointer}/`)]
    // `components` makes the parser report every `$ref` without a target.
    this.#parser = createSchemaParser({
      document: { components: {}, ...document },
      refs: this.#refs,
      names: names ?? this,
      options: pickDefined(options),
      ignoreRefSiblings,
      ...rest,
    })
  }

  // Arrow properties, so an adapter can destructure `schemas`.
  add: AdapterSchemas['add'] = ({ name, schema: declared, node, pointer }) => {
    const schema = declared ?? {}
    if (!node && !this.#hasOwnNames && this.#isAlias(schema) && this.has(schema.$ref)) return this.parse({ schema, pointer })

    const target = this.#claim({ source: node ?? schema, entry: node ? { name, node, pointer } : { name, schema, pointer } })
    this.#convertQueue()

    return ast.factory.createSchema({
      type: 'ref',
      name: target,
      ref: `${SCHEMA_REF_PREFIX}${escapePointerToken(target).replaceAll('%', '%25')}`,
      schema: this.#nodes.get(target),
    })
  }

  parse: AdapterSchemas['parse'] = ({ schema, ...rest }) => this.#parser.parse({ ...rest, schema: (schema ?? {}) as SchemaObject })

  // The parser asks for the name of each `$ref`, which adds a component that the adapter did not add itself.
  get($ref: string): string | undefined {
    const base = ast.ref.getName($ref)
    const source = this.#findTarget($ref)
    const names = this.#names.get(source)
    const name = names?.get(base) ?? (this.#isDefinition($ref) ? undefined : names?.values().next().value)
    const schema = this.#refs.resolve<JsonSchema>($ref, { report: false })
    const target = name ?? this.#claim({ source, entry: { name: base, schema, pointer: $ref } })

    return target === base ? undefined : target
  }

  has($ref: string): boolean {
    if (this.#isDefinition($ref)) return true
    const target = this.#findTarget($ref)

    return typeof target === 'object' && this.#names.has(target)
  }

  /**
   * Lists the named schemas, each after the ones it refers to, so a generated file declares a schema before its first use.
   */
  finish(): Array<ast.SchemaNode> {
    this.#convertQueue()
    this.#parser.report()
    const sorted: Array<ast.SchemaNode> = []
    const visited = new Set<string>()
    const visit = (name: string): void => {
      const node = this.#nodes.get(name)
      if (!node || visited.has(name)) return
      visited.add(name)
      for (const target of ast.graph.getRefNames(node)) visit(target)
      sorted.push(node)
    }
    for (const name of this.#nodes.keys()) visit(name)

    return sorted
  }

  // A `$ref` with other keywords is a schema of its own, unless the spec ignores them.
  #isAlias(schema: unknown): schema is { $ref: string } {
    return isReference(schema) && (this.#ignoreRefSiblings || Object.keys(schema).length === 1)
  }

  // Follows an alias to the schema it ends at, like `document.entries` does.
  #findTarget($ref: string): unknown {
    const seen = new Set([$ref])
    let target = this.#refs.resolve($ref, { report: false })
    while (this.#isAlias(target) && !seen.has(target.$ref)) {
      seen.add(target.$ref)
      target = this.#refs.resolve(target.$ref, { report: false })
    }

    return target
  }

  #isDefinition($ref: string): boolean {
    return this.#definitions.some((prefix) => $ref.startsWith(prefix))
  }

  // `source` is the schema in the spec that the names belong to.
  #claim({ source, entry }: { source: unknown; entry: NamedJsonSchema | NamedNode }): string {
    const names = memo(this.#names, source, () => new Map<string, string>())

    return memo(names, entry.name, () => {
      const target = this.#renamer.assign({ name: entry.name, emits: pascalCase })
      this.#queue.push({ ...entry, name: target })
      return target
    })
  }

  // Converting a schema can add the components it points to, so the queue grows while it runs.
  #convertQueue(): void {
    for (let entry = this.#queue.shift(); entry; entry = this.#queue.shift()) {
      const { name, pointer } = entry
      const node = entry.node ?? this.parse({ schema: entry.schema, name, pointer })
      this.#nodes.set(name, { ...node, name, ...(pointer && { pointer }) })
    }
  }
}

export function createSchemas(options: SchemasOptions): Schemas {
  return new Schemas(options)
}
