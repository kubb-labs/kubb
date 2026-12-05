---
'@kubb/core': minor
'@kubb/cli': minor
---

Print plain text for AI coding agents. When Claude Code, Cursor, Codex, or another agent runs `kubb generate`, the `cli` reporter prints a headline, the changed files, and each problem with its line, cause, fix, and docs link, without a banner or spinners.

```text
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen
versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0, @kubb/plugin-zod 5.31.0

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  why: A `$ref` could not be resolved in the source document.
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found

next: fix the errors above, then run `kubb generate` again
```

Pass `--reporter json` for the JSON report instead.

- `kubb validate` takes `--reporter cli|json`, prints the same plain text for an agent, and its errors now show the code, fix, and docs link.
- Warnings and a failed command's output print after the agent summary. A config that fails before its summary prints `✗ kubb generate failed` first.
- `createCliReporter` takes `audience: 'agent'` to render this layout.
- The `json` report lists each changed file in `files`, and each diagnostic in a local spec has a `position` with its file, line, and column.
- `kubb generate --reporter json` prints a failed report on stdout when the config does not load, instead of leaving stdout empty.
- The `json` report now also has `fileChanges`, `filesUnchanged`, and `filesFromLockfile` outside `--check`, and `filesCreated` counts added, modified, and unchanged files, as the `cli` summary does.
- An agent that runs `kubb generate` on an up-to-date project gets the `kubb-lock.json` skip, with one line of output.
- The agent output lists at most 20 problems, errors first, as Kubb Studio does, and prints a `versions:` line. The `json` report has the same `versions` object: the Kubb version and each installed extension package.
