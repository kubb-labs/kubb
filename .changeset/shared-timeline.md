---
'@kubb/cli': minor
'@kubb/studio': minor
'@kubb/core': minor
---

`kubb generate` and Kubb Studio now word a run the same way. The terminal and Studio draw the steps of one shared timeline: parse, plugins, write, format, lint, post-generate commands, and the result.

- The terminal log has a heading per step with its detail and duration, such as `Parsed spec  Pet Store · 6 schemas · 7 operations · 44ms` and `Ran 3 plugins  43ms`, and one line per plugin and per command. `--verbose` adds the written file paths and the command line of the formatter and linter.
- While a step runs, the spinner shows its count, such as `Running plugins  12/40 nodes` or `Writing files  3/15`. The live table of plugins and the file progress bar are gone.
- A failed formatter, linter, or post-generate command keeps its step heading, such as `Post-generate command failed`, with the command's exit code.
- `@kubb/studio/protocol` exports `createTimeline`, which turns a generation's events into those steps as they arrive.
- The events a runner sends hold more: the spec title and its schema and operation counts, the unchanged file count, a command's `name` and exit code, a problem's docs link, and the run's error and warning counts. Paths in command arguments and messages are relative to the project root.
- A command that exits with an error reports `` `<command>` exited with code <n> `` in place of `Hook execute failed: <command>`, and its result holds the `exitCode`.
- The deprecated `kubb:hooks:start`, `kubb:hook:start`, `kubb:hook:line`, `kubb:hook:end`, and `kubb:hooks:end` events are removed, from Kubb and from the events a runner sends to Kubb Studio. To upgrade, listen to `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end`, and `kubb:commands:end`, which carry the same payloads.
