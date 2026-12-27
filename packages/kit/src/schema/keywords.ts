import { metaDataKeys } from '@internals/utils'
import type { SchemaObject } from './types.ts'

/**
 * Tells which member of a `oneOf` or `anyOf` a value is, by the value of one property.
 */
export type Discriminator = {
  propertyName?: string
  /**
   * The `$ref` that each value of the property stands for. Without it, the value is the name of the schema.
   */
  mapping?: Record<string, string>
  /**
   * The `$ref` for a value that `mapping` does not list.
   */
  defaultRef?: string
}

/**
 * The keywords a spec adds to JSON Schema, by what they mean.
 */
export type KeywordOptions = {
  /**
   * Keywords that allow `null` when they are `true`, such as `nullable`. The first one that is set counts.
   */
  nullable?: ReadonlyArray<string>
  /**
   * Keywords that hold one example, next to the `examples` list of JSON Schema.
   */
  examples?: ReadonlyArray<string>
  /**
   * Other keywords that only describe a schema, such as `xml`. A list of titled `const` values stays an enum with them.
   */
  annotations?: ReadonlyArray<string>
  /**
   * Reads the value of `discriminator`.
   *
   * @example The name of a property, as in AsyncAPI
   * ```ts
   * discriminator: (value) => (typeof value === 'string' ? { propertyName: value } : undefined)
   * ```
   */
  discriminator?: (value: unknown) => Discriminator | undefined
}

/**
 * Reads the keywords that differ per spec, so the converters only know JSON Schema.
 *
 * @internal
 */
export class Keywords {
  /** Spellings of one keyword: any of them next to a `$ref` replaces all of the target's. */
  readonly spellings: ReadonlyArray<ReadonlyArray<string>>
  readonly #nullable: ReadonlyArray<string>
  readonly #examples: ReadonlyArray<string>
  readonly #annotations: ReadonlySet<string>
  readonly #descriptions: ReadonlySet<string>
  readonly #readDiscriminator: KeywordOptions['discriminator']

  constructor({ nullable = [], examples = [], annotations = [], discriminator }: KeywordOptions) {
    this.#nullable = nullable
    this.#examples = examples
    this.#annotations = new Set([...metaDataKeys, ...examples, 'if', 'then', 'else'])
    this.#descriptions = new Set([...metaDataKeys, ...examples, ...annotations, 'externalDocs'])
    this.#readDiscriminator = discriminator
    this.spellings = [['examples', ...examples], nullable]
  }

  allowsNull(schema: SchemaObject): boolean {
    const values = schema as Record<string, unknown>
    const keyword = this.#nullable.find((key) => (values[key] ?? null) !== null)

    return keyword !== undefined && values[keyword] === true
  }

  getExamples(schema: SchemaObject): Array<unknown> | undefined {
    if (Array.isArray(schema.examples)) return schema.examples
    const values = schema as Record<string, unknown>
    const keyword = this.#examples.find((key) => values[key] !== undefined)

    return keyword ? [values[keyword]] : undefined
  }

  getDiscriminator(schema: SchemaObject | undefined): Discriminator | undefined {
    return schema?.discriminator === undefined ? undefined : this.#readDiscriminator?.(schema.discriminator)
  }

  /** Whether the key is an annotation, or a condition, which the parser reads on its own. */
  isAnnotation(key: string): boolean {
    return this.#annotations.has(key)
  }

  isNullableKey(key: string): boolean {
    return this.#nullable.includes(key)
  }

  /** Whether the key only describes a schema, so leaving the schema out loses no validation. */
  isDescription(key: string): boolean {
    return this.#descriptions.has(key) || key.startsWith('x-')
  }
}

export function createKeywords(options: KeywordOptions = {}): Keywords {
  return new Keywords(options)
}
