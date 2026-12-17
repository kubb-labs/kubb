---
'@kubb/cli': minor
'@kubb/studio': minor
'@kubb/core': minor
---

`kubb generate` and Kubb Studio now word a run the same way. Both draw the steps of one shared run log: parse, plugins, write, format, lint, post-generate commands, and the result.

- The terminal log has a heading per step with its detail and duration, such as `Parsed spec  Pet Store · 6 schemas · 7 operations · 44ms` and `Ran 3 plugins  43ms`, and one line per plugin and per command. `--verbose` adds the written file paths and the command line of the formatter and linter.
- A failed formatter, linter, or post-generate command keeps its step heading, such as `Post-generate command failed`, with the command's exit code.
- `@kubb/studio/protocol` exports `toRunLog`, which turns a generation's events into those steps.
- The events a runner sends hold more: the spec title and its schema and operation counts, the unchanged file count, a command's `name` and exit code, a problem's docs link, and the run's error and warning counts. Paths in command arguments and messages are relative to the project root.
- A command that exits with an error reports `` `<command>` exited with code <n> `` in place of `Hook execute failed: <command>`, and its result holds the `exitCode`.
