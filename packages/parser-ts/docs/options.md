# Options

`parserTs()` and `parserTsx()` take one option, `extension`, which sets the extension of the relative imports and exports they write.

## Options overview

| Option                    | Purpose                                                         | Default         |
| ------------------------- | --------------------------------------------------------------- | --------------- |
| [`extension`](#extension) | Extension written on relative `import` and `export` specifiers. | `{ '.ts': '' }` |

## Option details

### extension

Maps a generated file's extension to the extension its relative specifiers get. `''` drops it. Package specifiers and file names on disk never change.

|          |                          |
| -------- | ------------------------ |
| Type     | `Record<string, string>` |
| Required | `false`                  |
| Default  | `{ '.ts': '' }`          |

| Value                     | Writes              | Use it when                                                                                   |
| ------------------------- | ------------------- | --------------------------------------------------------------------------------------------- |
| `{ '.ts': '' }` (default) | `import './api'`    | A bundler or `moduleResolution: 'bundler'` resolves the files.                                |
| `{ '.ts': '.js' }`        | `import './api.js'` | You compile the output to ESM JavaScript.                                                     |
| `{ '.ts': '.ts' }`        | `import './api.ts'` | Node.js runs the `.ts` files directly, or you compile with `rewriteRelativeImportExtensions`. |

The map also applies to the runtime templates a plugin copies into the output, such as the `.kubb/` files of `@kubb/plugin-fetch`.

> [!NOTE]
> `parserTsx` reads only its own map. Set the `.tsx` key on it, such as `parserTsx({ extension: { '.tsx': '.js' } })`.

Specifiers in a file whose extension has no key lose their extension too. A relative specifier without an extension stays unchanged.
