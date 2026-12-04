---
'@kubb/mcp': minor
---

`kubb mcp` now has two tools: `kubb_generate` and `kubb_validate`. Agents run the CLI for the rest, and Kubb Studio covers run history, lookup, and multiple agents.

| Removed tool  | Run instead                                        |
| ------------- | -------------------------------------------------- |
| `kubb_diff`   | `kubb generate --diff`, or `--check` for a summary |
| `kubb_init`   | `kubb init --yes`                                  |
| `kubb_add`    | `kubb add <id> --yes`                              |
| `kubb_update` | `kubb update --yes`                                |
| `kubb_remove` | `kubb remove <id> --yes`                           |
| `kubb_list`   | `kubb list`                                        |
