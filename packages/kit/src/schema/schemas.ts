import { createRenamer, escapePointerToken, isReference, memo, pascalCase, SCHEMA_REF_PREFIX } from '@internals/utils'
import { ast } from '@kubb/ast'
import type { SchemaOptions } from './options.ts'
import { createRefs, type Refs } from './refs.ts'
import { createSchemaParser, type SchemaNames, type SchemaParser, type SchemaParserOptions } from './schemaParser.ts'
import type { SchemaObject } from './types.ts'

type JsonSchema = SchemaObject | boolean

type NamedSchema = {
  name: string
  schema: JsonSchema | ast.SchemaNode
  /**
   * Where the schema is in the spec, such as `#/components/schemas/Pet`. Kubb then shows the line of a problem.
   */
  pointer?: string
}

/**
 * Collects the schemas of a spec. It reads `dateType`, `integerType`, `unknownType`, `emptySchemaType` and `enumSuffix` from
 * the resolved options of the adapter, and uses the default for an option the adapter does not have.
 *
 * @experimental It can change in a minor release.
 */
export type AdapterSchemas = {
  /**
   * Adds a schema to the tree under `name` and returns a reference to it. It takes a JSON Schema or a `SchemaNode`. A taken
   * name gets a number. A JSON Schema that is only a `$ref` to a named schema gets no second name.
   *
   * A schema that a `$ref` to `#/components/schemas` names is added on its own. Add one from another place, such as
   * `#/$defs`, before the schemas that point to it.
   *
   * @example
   * ```ts
   * const payload = schemas.add({ name: 'LightMeasured', schema: message.payload })
   * ```
   */
  add(options: NamedSchema): ast.SchemaNode
  /**
   * Turns a JSON Schema into a `SchemaNode` for the place it is used, such as a parameter. `name` is the start of the name of
   * an enum in it.
   */
  parse(options: Partial<Pick<NamedSchema, 'name' | 'pointer'>> & { schema: JsonSchema }): ast.SchemaNode
}

function isSchemaNode(schema: NamedSchema['schema']): schema is ast.SchemaNode {
  return typeof schema === 'object' && 'kind' in schema && schema.kind === 'Schema'
}

// An option that is `undefined` must not replace the default.
function pickDefined(options: object): Partial<SchemaOptions> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))
}

/**
 * `names` are the names an adapter chose itself, by `$ref`. `add` then keeps every name, and adds no schema on its own.
 */
export type SchemasOptions = Partial<Pick<SchemaParserOptions, 'refs' | 'names' | 'discriminatorMode' | 'ignoreRefSiblings'>> & {
  document: object
  options: object
}

class Schemas implements AdapterSchemas, SchemaNames {
  readonly #refs: Refs
  readonly #parser: SchemaParser
  readonly #hasOwnNames: boolean
  readonly #renamer = createRenamer()
  // The names of each schema, by the name that was asked for.
  readonly #names = memo.create<unknown, Map<string, string>>()
  readonly #nodes = new Map<string, ast.SchemaNode>()
  readonly #queue: Array<NamedSchema> = []

  constructor({ document, options, refs = createRefs(document), names, ...rest }: SchemasOptions) {
    this.#refs = refs
    this.#hasOwnNames = !!names
    // `components` makes the parser report every `$ref` without a target.
    this.#parser = createSchemaParser({
      document: { components: {}, ...document },
      refs: this.#refs,
      names: names ?? this,
      options: pickDefined(options),
      ...rest,
    })
  }

  // Arrow properties, so an adapter can destructure `schemas`.
  add = ({ name, schema, pointer }: NamedSchema): ast.SchemaNode => {
    const isAlias = isReference(schema) && Object.keys(schema).length === 1 && this.#isNamed(schema.$ref)
    if (isAlias && !this.#hasOwnNames) return this.parse({ schema, pointer })

    const target = this.#claim({ name, schema, pointer })
    this.#convertQueue()

    return ast.factory.createSchema({
      type: 'ref',
      name: target,
      ref: `${SCHEMA_REF_PREFIX}${escapePointerToken(target).replaceAll('%', '%25')}`,
      schema: this.#nodes.get(target),
    })
  }

  parse: AdapterSchemas['parse'] = ({ schema, ...rest }) => this.#parser.parse({ ...rest, schema: schema as SchemaObject })

  // The parser asks for the name of each `$ref`, which adds a component that the adapter did not add itself.
  get($ref: string): string | undefined {
    const base = ast.ref.getName($ref)
    const source = this.#findTarget($ref)
    const names = this.#names.get(source)
    const name = names?.get(base) ?? ($ref.startsWith(SCHEMA_REF_PREFIX) ? undefined : names?.values().next().value)
    const schema = this.#refs.resolve<JsonSchema>($ref, { report: false })
    const target = name ?? this.#claim({ name: base, schema: schema!, pointer: $ref, source })

    return target === base ? undefined : target
  }

  has($ref: string): boolean {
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

  // Follows an alias to the schema it ends at, like `document.entries` does, so both find the same names.
  #findTarget($ref: string): unknown {
    const seen = new Set([$ref])
    let target = this.#refs.resolve($ref, { report: false })
    while (isReference(target) && !seen.has(target.$ref)) {
      seen.add(target.$ref)
      target = this.#refs.resolve(target.$ref, { report: false })
    }

    return target
  }

  #isNamed($ref: string): boolean {
    return $ref.startsWith(SCHEMA_REF_PREFIX) || this.has($ref)
  }

  // `source` is the schema in the spec that the names belong to.
  #claim({ name, schema, pointer, source = schema }: NamedSchema & { source?: unknown }): string {
    const names = memo(this.#names, source, () => new Map<string, string>())

    return memo(names, name, () => {
      const target = this.#renamer.assign({ name, emits: pascalCase })
      this.#queue.push({ name: target, schema, pointer })
      return target
    })
  }

  // Converting a schema can add the components it points to, so the queue grows while it runs.
  #convertQueue(): void {
    for (let entry = this.#queue.shift(); entry; entry = this.#queue.shift()) {
      const { name, schema, pointer } = entry
      const node = isSchemaNode(schema) ? schema : this.parse({ schema, name, pointer })
      this.#nodes.set(name, { ...node, name, ...(pointer && { pointer }) })
    }
  }
}

/**
 * Creates the `schemas` that `parse` of an adapter gets. Use it only in an adapter that names its schemas itself, such as
 * `@kubb/adapter-oas`, and return what `finish` lists.
 *
 * @experimental It can change in a minor release.
 */
export function createSchemas(options: SchemasOptions): Schemas {
  return new Schemas(options)
}
