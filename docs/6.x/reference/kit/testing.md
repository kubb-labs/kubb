---
layout: doc
title: Testing - Test a template with renderTemplate
description: renderTemplate from kubb/kit/testing renders one template in a test, without a spec file and without writing to disk. Covers its options and what it returns.
outline:
  - 2
  - 3
order: 4
navigation:
  title: Testing
  icon: i-iconoir-test-tube
---

# Testing

`renderTemplate` from `kubb/kit/testing` renders one [template](/docs/6.x/reference/kit/templates) the way a generation does. It needs no spec file, writes nothing to disk, and works in any test runner.

To test a whole plugin with a spec, [generate with `output.write: false`](/docs/6.x/tutorials/creating-plugins#_5-test-the-output) instead.

## `renderTemplate` {#rendertemplate}

```typescript [Signature]
function renderTemplate<TOptions extends PluginType = PluginType>(
  template: Template<TOptions>,
  options?: RenderTemplateOptions<TOptions>,
): Promise<GenerateResult>
```

Take a template that writes the name of each schema:

```tsx [schemaNames.tsx]
import { defineTemplate } from 'kubb/kit'
import { Const, File } from 'kubb/jsx'

export const schemaNames = defineTemplate({
  kind: 'Schema',
  render(node, ctx) {
    return (
      <File {...ctx.file(node)}>
        <Const export name="name">{`'${node.name}'`}</Const>
      </File>
    )
  },
})
```

To test it, build the nodes with [`ast.factory`](/docs/6.x/reference/kit/ast#factory-functions) and pass them as the spec:

```typescript [schemaNames.test.ts]
import { expect, it } from 'vitest'
import { ast } from 'kubb/kit'
import { renderTemplate } from 'kubb/kit/testing'
import { schemaNames } from './schemaNames'

it('writes the name of a schema', async () => {
  const pet = ast.factory.createSchema({ type: 'string', name: 'Pet' })
  const { files } = await renderTemplate(schemaNames, { schemas: [pet] })

  expect(files[0]?.text).toContain("export const name = 'Pet'")
})
```

### Options {#rendertemplate-options}

Every option is optional.

| Option       | Type                   | Holds                                                                                               |
| ------------ | ---------------------- | --------------------------------------------------------------------------------------------------- |
| `schemas`    | `Array<SchemaNode>`    | The schemas of the spec, for `ctx.schemas`. A `'Schema'` template renders each one                  |
| `operations` | `Array<OperationNode>` | The operations of the spec, for `ctx.operations`. An `'Operation'` template renders each one        |
| `meta`       | `InputMeta`            | The document metadata, for `ctx.meta`                                                               |
| `options`    | `TResolvedOptions`     | The plugin's options, for `ctx.options`. `exclude`, `include`, and `override` apply                 |
| `resolver`   | `Resolver`             | The plugin's [resolver](/docs/6.x/reference/kit/resolvers)                                          |
| `macros`     | `Array<Macro>`         | Macros that run on each node before the template                                                    |
| `printer`    | `PrinterFactory`       | The plugin's [`printer`](/docs/6.x/reference/kit/plugins#printer) factory, for `ctx.printer`        |
| `plugins`    | `Array<Plugin>`        | Other plugins the template reads, such as with [`ctx.from`](/docs/6.x/reference/kit/templates#from) |
| `name`       | `string`               | The name of the plugin the template belongs to, `'plugin-test'` by default                          |

- An `'Operations'` template renders once, also without operations.
- A `'Schema'` template also renders the schemas you pass only for a `$ref` to resolve. Find the file you test by `baseName`.

### Result {#rendertemplate-result}

`renderTemplate` returns the result of the generation:

- `files` holds each file with its printed source as `text`, without the default banner. The files of `plugins` are in it too.
- `diagnostics` holds what the template reported with `ctx.warn()` and `ctx.info()`.

The first problem a template reports with `ctx.error()`, or throws, rejects the promise with a `Diagnostics.Error`.
