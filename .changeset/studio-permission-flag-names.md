---
'@kubb/cli': minor
'@kubb/studio': minor
---

Rename three `kubb studio` permission flags so they match what they allow:

- `--allow-install` is now `--allow-add`, since it lets Studio run `kubb add`.
- `--allow-save-input` is now `--allow-input-edit`, since it lets Studio save the `input` spec it sends.
- `--allow-read-ast` is now `--allow-read-input`, since it lets Studio read the parsed `input` spec.

The old flags still work, but they no longer show in the help and print a deprecation warning. Saved project permissions keep working.

The permission keys in `@kubb/studio/protocol` follow the new names: `allowInstall` is now `allowAdd`, `allowSaveInput` is now `allowInputEdit`, and `allowReadAst` is now `allowReadInput`. The `RunnerPermission` constants and refusal messages are renamed to match: `ADD`, `INPUT_EDIT`, `READ_INPUT`, `ADD_NOT_ALLOWED`, `INPUT_EDIT_NOT_ALLOWED`, and `READ_INPUT_NOT_ALLOWED`. Kubb Studio reads the new keys, so update the runner and Studio together.

`--allow-add`, `--allow-remove`, and `--allow-input-edit` no longer need `--allow-config-edit`. Each one now covers the `kubb.config.ts` change its own action makes. `--allow-config-edit` covers every other config edit from the Studio editor, such as plugin options or adding a plugin to the list.
