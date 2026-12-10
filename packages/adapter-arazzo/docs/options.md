# Options

Pass these options to `adapterArazzo()`. All are optional.

## Options overview

| Option                                | Purpose                               | Default               |
| ------------------------------------- | ------------------------------------- | --------------------- |
| **Reading the spec**                  |                                       |                       |
| [`validate`](#validate)               | Validate the Arazzo and OpenAPI specs | `false`               |
| **Schema shape**                      |                                       |                       |
| [`discriminator`](#discriminator)     | How OpenAPI discriminators apply      | `'preserve'`          |
| [`enums`](#enums)                     | Where inline input enums live         | `'inline'`            |
| [`enumSuffix`](#enumsuffix)           | Suffix of derived enum names          | `'enum'`              |
| **Type mapping**                      |                                       |                       |
| [`dateType`](#datetype)               | Type of date and time fields          | `'string'`            |
| [`integerType`](#integertype)         | Type of `int64` and `uint64` fields   | `'bigint'`            |
| [`unknownType`](#unknowntype)         | Type of open schemas and expressions  | `'unknown'`           |
| [`emptySchemaType`](#emptyschematype) | Type of empty schemas                 | Same as `unknownType` |

## Option details

### Reading the spec

#### validate

`true` checks the Arazzo document and referenced OpenAPI descriptions while generating and reports each problem as a [`KUBB_INVALID_SPEC`](https://kubb.dev/docs/5.x/reference/diagnostics#kubb-invalid-spec) warning without stopping the build. [`kubb validate`](https://kubb.dev/docs/5.x/reference/commands/validate) lists every error.

|          |           |
| -------- | --------- |
| Type     | `boolean` |
| Required | `false`   |
| Default  | `false`   |

### Schema shape

#### discriminator

How `discriminator` fields on referenced `oneOf` and `anyOf` schemas apply.

|          |                             |
| -------- | --------------------------- |
| Type     | `'preserve' \| 'propagate'` |
| Required | `false`                     |
| Default  | `'preserve'`                |

#### enums

Where inline enums in workflow inputs live (`'inline'` on the property or `'root'` lifted into top-level schemas).

|          |                      |
| -------- | -------------------- |
| Type     | `'inline' \| 'root'` |
| Required | `false`              |
| Default  | `'inline'`           |

#### enumSuffix

Suffix appended to derived enum names.

|          |                           |
| -------- | ------------------------- |
| Type     | `'enum' \| (string & {})` |
| Required | `false`                   |
| Default  | `'enum'`                  |

### Type mapping

#### dateType

How `date-time`, `date`, and `time` schemas are represented.

|          |                                                                                     |
| -------- | ----------------------------------------------------------------------------------- |
| Type     | `false \| 'string' \| 'stringOffset' \| 'stringLocal' \| 'date' \| DateTypeOptions` |
| Required | `false`                                                                             |
| Default  | `'string'`                                                                          |

#### integerType

How `int64` and `uint64` fields map to TypeScript. Other integers always map to `number`.

|          |                        |
| -------- | ---------------------- |
| Type     | `'bigint' \| 'number'` |
| Required | `false`                |
| Default  | `'bigint'`             |

#### unknownType

Fallback AST type for open JSON Schemas and output expressions that cannot be inferred statically.

|          |                                |
| -------- | ------------------------------ |
| Type     | `'unknown' \| 'any' \| 'void'` |
| Required | `false`                        |
| Default  | `'unknown'`                    |

#### emptySchemaType

Fallback AST type for empty `{}` schemas. Defaults to `unknownType`.

|          |                                |
| -------- | ------------------------------ |
| Type     | `'unknown' \| 'any' \| 'void'` |
| Required | `false`                        |
| Default  | Same as `unknownType`          |
