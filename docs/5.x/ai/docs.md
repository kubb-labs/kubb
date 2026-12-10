---
layout: doc
title: Give an assistant the Kubb docs
description: Give an AI assistant current Kubb documentation through Context7 or the llms.txt and llms-full.txt files, so it writes a correct kubb.config.ts.
outline:
  - 2
  - 3
order: 4
navigation:
  title: Docs for assistants
  icon: i-iconoir-page-search
---

# Give an assistant the Kubb docs

An assistant that reads the current docs writes a `kubb.config.ts` for Kubb v5, not an older version.

## Context7 {#context7}

[Context7](https://context7.com) loads the pages that match your prompt from two libraries:

| Library ID           | Holds                                     |
| -------------------- | ----------------------------------------- |
| `/kubb-labs/kubb`    | Core docs: configuration, CLI, `kubb/kit` |
| `/kubb-labs/plugins` | Each official plugin's options and guides |

::steps{level="3"}

### Set up Context7

Run the setup, pick your assistant, and choose MCP or the docs skill:

```shell [Terminal]
npx ctx7 setup
```

### Ask with Context7

Include `use context7` in your prompt. Naming the library IDs skips the search:

```text [Prompt]
Create a kubb.config.ts that generates TypeScript types, a Fetch client, and React Query hooks
from ./petStore.yaml. Use Context7 libraries /kubb-labs/kubb and /kubb-labs/plugins.
```

::

> [!TIP]
> Add a rule to your assistant's instructions to use Context7 for Kubb questions.

## llms.txt {#llms-txt}

Any assistant that reads URLs can use these files:

| File                                                               | Holds                                        |
| ------------------------------------------------------------------ | -------------------------------------------- |
| [`https://kubb.dev/llms-full.txt`](https://kubb.dev/llms-full.txt) | The complete docs in one file                |
| [`https://kubb.dev/llms.txt`](https://kubb.dev/llms.txt)           | One line per page, for small context windows |

```text [Prompt]
Read https://kubb.dev/llms-full.txt and answer questions about Kubb.
```
