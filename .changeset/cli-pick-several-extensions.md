---
'@kubb/cli': minor
'kubb': minor
---

`kubb add` and `kubb remove` take several ids, and without ids they let you pick several extensions from a searchable list.

- Each id runs in turn with its own preview, confirmation, and summary. `kubb add` adds a plugin before the plugins that need it, and `kubb remove` removes it after them.
- Answering no skips one id, and Ctrl+C or Esc stops the run. `kubb add` does not ask again about a plugin you declined, and `kubb remove` skips the plugins a kept plugin needs without an error. When an id fails, the exit code stays non-zero and the next ids still run.
- `kubb add` lists only the extensions the project has not installed, and none that ship with `kubb`. `kubb remove` lists the installed ones, except adapters and the extensions that ship with `kubb`.
- Without ids, `--yes` or a run outside a terminal, such as in CI, exits with code 2.
- The pickers of `kubb add`, `kubb remove`, and `kubb update` show each extension the way Kubb Studio does, sorted by id, such as `plugin-zod · Zod schemas from your spec` or `plugin-ts · 1.2.0 → 2.0.0 · major`.
