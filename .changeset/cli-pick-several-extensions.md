---
'@kubb/cli': minor
'kubb': minor
---

`kubb add` and `kubb remove` take several ids, and without ids they let you pick several extensions from a searchable list.

- Each id runs in turn with its own preview, confirmation, and summary. When one fails, the exit code stays non-zero and the next ids still run.
- `kubb remove` without ids lists the installed extensions, less the ones that ship with `kubb`. `--yes` still needs at least one id.
- The pickers of `kubb add`, `kubb remove`, and `kubb update` show each extension the way Kubb Studio does, sorted by id, such as `plugin-zod · Zod schemas from your spec` or `plugin-ts · 1.2.0 → 2.0.0 · major`.
