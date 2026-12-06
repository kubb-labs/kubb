---
layout: doc
title: kubb search - Find extensions in the registry
description: The search command finds Kubb plugins, adapters, and parsers in the
  extension registry by words in their id, package, name, or description.
outline:
  - 2
  - 3
order: 7
navigation:
  title: kubb search
  icon: i-iconoir-search
---

# kubb search

`kubb search <query>` finds plugins, adapters, and parsers in the [extension registry](/extensions). Each word in the query must appear in the id, the package name, the display name, or the description. Case does not matter.

Ids, versions, and project files work as in [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Terminal]
kubb search query
```

```text [Output]
ID                              VERSION  DESCRIPTION
plugin-react-query (installed)  5.14.4   Generates typed TanStack Query helpers for React from your Open…
plugin-valibot                  0.4.5    Generates Valibot v1 schemas from your OpenAPI spec so you vali…
plugin-vue-query                5.14.4   Generates typed TanStack Query helpers for Vue from your OpenAP…
plugin-zod                      5.13.5   Generates Zod v4 schemas from your OpenAPI spec so you validate…
```

| Column        | What it shows                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ID`          | The id to pass to [`kubb add`](/docs/5.x/reference/commands/add). `(installed)` marks a package the project already lists. |
| `VERSION`     | The version the registry pins.                                                                                             |
| `DESCRIPTION` | The first sentence of the description, cut at 64 characters.                                                               |

Pass more words to narrow the search, such as `kubb search react query`.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The search runs, also when nothing matches.                                                                                               |
| `1`  | The registry cannot be read, or `KUBB_REGISTRY` is neither an `https://` URL nor an `http://` URL on `localhost`, `127.0.0.1` or `[::1]`. |
| `2`  | The query is missing, or a flag is unknown.                                                                                               |

## Less common cases {#less-common-cases}

### Command output {#command-output}

- It prints up to 20 matches, sorted by id, then `and <n> more` when more match.
- When nothing matches, it prints `No extensions match "<query>". Try one word, such as zod.`
- `(installed)` follows the same rules as [`kubb list`](/docs/5.x/reference/commands/list): a dependency in the `package.json` of the current folder.
