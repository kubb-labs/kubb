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

`kubb search` finds plugins, adapters, and parsers in the [extension registry](/extensions). Each query word must appear, in any case, in the id, package name, display name, or description.

```shell [Usage]
kubb search <query>
```

## Examples

`kubb search react query` prints:

```text [Output]
ID                              VERSION  DESCRIPTION
plugin-react-query (installed)  5.14.4   Generates typed TanStack Query helpers for React from your Open…
```

## Output columns

| Column        | What it shows                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ID`          | The id for [`kubb add`](/docs/5.x/reference/commands/add). `(installed)` marks a dependency in the current `package.json`. |
| `VERSION`     | The pinned version.                                                                                                        |
| `DESCRIPTION` | The first sentence, cut at 64 characters.                                                                                  |

- It prints up to 20 matches, sorted by id, then `and <n> more. Add a word to narrow the search.`
- With no match, it prints `No extensions match "<query>". Try one word, such as zod.`

## Exit codes {#exit-codes}

| Code | When                                                                                                              |
| ---- | ----------------------------------------------------------------------------------------------------------------- |
| `0`  | The search runs, also when nothing matches.                                                                       |
| `1`  | The registry cannot be read, or [`KUBB_REGISTRY`](/docs/5.x/reference/commands#environment-variables) is invalid. |
| `2`  | The query is missing, or a flag is unknown.                                                                       |
