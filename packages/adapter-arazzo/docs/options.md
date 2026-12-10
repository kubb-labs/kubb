# Options

Pass these options to `adapterArazzo()`. All are optional.

## Options overview

| Option                                | Purpose                               | Default               |
| ------------------------------------- | ------------------------------------- | --------------------- |
| [`validate`](#validate)               | Validate Arazzo workflow references.  | `false`               |
| [`discriminator`](#discriminator)     | How OpenAPI discriminators apply.     | `'preserve'`          |
| [`enums`](#enums)                     | Where inline input enums live.        | `'inline'`            |
| [`enumSuffix`](#enumsuffix)           | Suffix of derived enum names.         | `'enum'`              |
| [`dateType`](#datetype)               | Type of date and time fields.         | `'string'`            |
| [`integerType`](#integertype)         | Type of `int64` and `uint64` fields.  | `'bigint'`            |
| [`unknownType`](#unknowntype)         | Type of open schemas and expressions. | `'unknown'`           |
| [`emptySchemaType`](#emptyschematype) | Type of empty schemas.                | Same as `unknownType` |

## Option details

### validate

`true` checks the Arazzo document for structural issues (missing metadata, duplicate IDs, invalid `goto` or `dependsOn` targets) while generating and reports each problem as a [`KUBB_INVALID_SPEC`](https://kubb.dev/docs/5.x/reference/diagnostics#kubb-invalid-spec) warning without stopping the build. Run `kubb validate` to fail on spec errors.

### discriminator

Controls how `discriminator` fields on `oneOf` and `anyOf` schemas in referenced OpenAPI specs and workflow inputs are interpreted (`'preserve'` or `'propagate'`).

### enums

Controls whether inline enums in workflow inputs stay inline (`'inline'`) or lift to top-level schemas (`'root'`).

### enumSuffix

Suffix appended to derived enum names (default `'enum'`).

### dateType

Controls how `date-time`, `date`, and `time` schemas are represented (`'string'`, `'stringOffset'`, `'stringLocal'`, `'date'`, `false`, or `{ dateTime?, date?, time? }`).

### integerType

Controls how `int64` and `uint64` integers map (`'bigint'` or `'number'`).

### unknownType

Fallback AST type (`'unknown'`, `'any'`, or `'void'`) for open JSON Schemas and output expressions that cannot be inferred statically.

### emptySchemaType

Fallback AST type for empty `{}` schemas. Defaults to `unknownType`.
