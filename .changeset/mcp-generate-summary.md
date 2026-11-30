---
'@kubb/mcp': minor
---

`kubb_generate` answers with the summary `kubb generate` prints, such as `✓ Generated 14 files · 11 unchanged` and `3 modified · +11 −7`, instead of `Build completed successfully!`. While it runs, it reports progress: one step per plugin, such as `plugin-ts completed in 14ms`, and one for writing the files. Claude Code gets the summary in color.
