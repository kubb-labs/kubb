---
layout: doc
title: Kubb vs orval, HeyAPI, and openapi-typescript
description: Compare Kubb with orval, HeyAPI, and openapi-typescript on speed, memory, generated outputs, OpenAPI 3.2 support, type safety, and client runtime.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Comparison
  icon: i-iconoir-mirror
---

# Kubb vs orval, HeyAPI, and openapi-typescript

[orval](https://github.com/orval-labs/orval), [HeyAPI](https://github.com/hey-api/hey-api), and [openapi-typescript](https://github.com/openapi-ts/openapi-typescript) also generate code from OpenAPI specs. You can move from [orval](/docs/6.x/migrate/from-orval), [HeyAPI](/docs/6.x/migrate/from-hey-api), or [openapi-typescript](/docs/6.x/migrate/from-openapi-typescript) one output at a time.

> [!WARNING]
> openapi-typescript is unmaintained:
>
> - Since September 2026, it gets [no more updates, security fixes included](https://github.com/openapi-ts/openapi-typescript/issues/2874).
> - `openapi-fetch`, `openapi-react-query`, and `openapi-metadata` have been in [maintenance mode](https://github.com/openapi-ts/openapi-typescript/discussions/2559) since December 2025.

## Speed, CPU time, and memory

Each tool generates types, Zod schemas, and a fetch client from specs of 0.1 to 33 MB.

- Kubb is fastest on every spec. HeyAPI comes closest on the 1.2 MB spec with multiple files, where it takes 8% longer.
- Against HeyAPI, with one file per generator, Kubb is 1.6 to 2.9× faster and uses 1.9 to 2.5× less memory.
- Against orval, Kubb is 1.3 to 1.4× faster with one file, and 1.3 to 2.4× faster with multiple files.
- orval uses 4 to 7% less memory on the 33 MB spec. Kubb uses less on the smaller ones.

::tool-benchmark{version="6.x"}
::

::collapsible{name="how we measured, in January 2027"}

- Median of ten runs, five on the 11.8 MB spec, or three on the 33 MB spec. Node 24, Linux x64, 4 cores.
- Kubb v6 and its plugins built from `main`, after 6.0.0-beta.3, `@hey-api/openapi-ts` 0.99.0, orval 8.57.0.
- Synthetic OpenAPI 3.0 specs with 10 to 2,800 resources, validation off in every tool.
- Multiple files: Kubb groups by tag, and orval uses `tags-split`. HeyAPI cannot split its output, so it writes the same 17 files in both tabs.
- Each tool could use 8 GB of memory (`NODE_OPTIONS=--max-old-space-size=8192`). With the 2.2 GB default of this machine, HeyAPI runs out of memory on the 33 MB spec.

::

## Plugin and feature coverage

Checked in December 2026 against orval 8.57.0, HeyAPI 0.99.0, and openapi-typescript 7.13.0. All four read OpenAPI 3.0 and 3.1.

✅ built in, 🟠 partial, 🟡 community or separate package, 🔶 needs extra user code, 🛑 not supported.

| Feature                                                            |      Kubb      |     orval      |     HeyAPI     |   openapi-ts   |
| ------------------------------------------------------------------ | :------------: | :------------: | :------------: | :------------: |
| [OpenAPI 2.0 input](/extensions/kubb-labs/adapter-oas)             |       ✅       |       ✅       |       ✅       | 🛑<sup>1</sup> |
| [OpenAPI 3.2 input](/extensions/kubb-labs/adapter-oas)             | ✅<sup>2</sup> | 🟠<sup>2</sup> | 🛑<sup>2</sup> | 🛑<sup>2</sup> |
| [HTTP client (Axios, Fetch)](/extensions/kubb-labs/plugin-axios)   |       ✅       |       ✅       |       ✅       | 🔶<sup>3</sup> |
| [Ky HTTP client](/extensions/kubb-labs/plugin-ky)                  | ✅<sup>4</sup> | 🔶<sup>5</sup> |       ✅       |       🛑       |
| [React Query hooks](/extensions/kubb-labs/plugin-react-query)      |       ✅       |       ✅       |       ✅       | 🟡<sup>3</sup> |
| [Vue Query composables](/extensions/kubb-labs/plugin-vue-query)    |       ✅       |       ✅       |       ✅       |       🛑       |
| [SWR hooks](/extensions/kubb-labs/plugin-swr)                      |       ✅       |       ✅       | 🛑<sup>6</sup> |       🟡       |
| [Zod validation schemas](/extensions/kubb-labs/plugin-zod)         |       ✅       |       ✅       |       ✅       |       🛑       |
| [Valibot validation schemas](/extensions/kubb-labs/plugin-valibot) | ✅<sup>4</sup> |       ✅       |       ✅       |       🛑       |
| [MSW request handlers](/extensions/kubb-labs/plugin-msw)           |       ✅       |       ✅       | 🟠<sup>6</sup> |       🛑       |
| [Faker.js mock data](/extensions/kubb-labs/plugin-faker)           |       ✅       |       ✅       | 🟠<sup>6</sup> |       🛑       |
| [Cypress E2E tests](/extensions/kubb-labs/plugin-cypress)          |       ✅       |       🛑       |       🛑       |       🛑       |
| [MCP server](/extensions/kubb-labs/plugin-mcp)                     |       ✅       |       ✅       |       🛑       |       🛑       |
| [Redoc API documentation](/extensions/kubb-labs/plugin-redoc)      |       ✅       |       🛑       |       🛑       |       🛑       |
| [Barrel index files](/docs/6.x/reference/barrels)                  |       ✅       |       ✅       |       ✅       |       🛑       |

1. openapi-typescript 7 reads 3.0 and 3.1 only. Convert 2.0 first, or use version 5.
2. See [OpenAPI 3.2 features](#openapi-3-2-features).
3. openapi-typescript generates types only. Clients and hooks come from the `openapi-fetch` and `openapi-react-query` runtimes.
4. `@kubb/plugin-ky` and `@kubb/plugin-valibot` are in beta.
5. orval needs a [custom client](https://orval.dev/docs/guides/custom-client) that calls Ky.
6. HeyAPI ships MSW and Faker plugins that its docs list as in progress, and lists SWR as planned.

### OpenAPI 3.2 features {#openapi-3-2-features}

HeyAPI and openapi-typescript read a 3.2 spec without an error, also when they skip a feature:

| Feature                             | Kubb |   orval   | HeyAPI, openapi-ts |
| ----------------------------------- | :--: | :-------: | :----------------: |
| `QUERY`                             |  ✅  |    ✅     |      Skipped       |
| `additionalOperations`              |  ✅  |  Skipped  |      Skipped       |
| `querystring` parameters            |  ✅  |  Skipped  |      Dropped       |
| `itemSchema` for server-sent events |  ✅  |    ✅     |     `unknown`      |
| `itemSchema` for JSON Lines         |  ✅  | `unknown` |     `unknown`      |
| `components/mediaTypes`             |  ✅  | `unknown` |     `unknown`      |

## Type safety and response handling

openapi-typescript has no generated client, so this table and the next leave it out. The other three all handle:

- Multiple 2xx responses.
- `default` and wildcard (`4xx`, `5xx`) responses.
- Zod v4 schemas tied to the types.

| Feature                                                                                          |      Kubb      |     orval      |     HeyAPI     |
| ------------------------------------------------------------------------------------------------ | :------------: | :------------: | :------------: |
| [Status-discriminated response result](/extensions/kubb-labs/plugin-fetch/guides/error-handling) | ✅<sup>1</sup> | 🔶<sup>2</sup> | 🔶<sup>3</sup> |
| Multiple content types per response                                                              |       ✅       |       ✅       | 🛑<sup>4</sup> |
| [Typed error responses](/extensions/kubb-labs/plugin-fetch/guides/error-handling)                |       ✅       | 🔶<sup>2</sup> |       ✅       |
| [Throw or return the error per call](/extensions/kubb-labs/plugin-fetch/guides/error-handling)   |       ✅       |       🛑       |       ✅       |

1. When the operation declares a `default` response, Kubb's `status` does not narrow the result. orval's does.
2. Only orval's `fetch` client returns a status union and typed error body. Its other clients return the success type.
3. HeyAPI returns `{ data, error }` with no `status` to switch on.
4. HeyAPI keeps only the JSON shape when a response also offers XML.

## Client runtime

| Feature                                                                                                                      | Kubb |     orval      |     HeyAPI     |
| ---------------------------------------------------------------------------------------------------------------------------- | :--: | :------------: | :------------: |
| [Parameter styles from the spec](/extensions/kubb-labs/plugin-fetch/guides/serialization#parameter-styles)                   |  ✅  | 🔶<sup>1</sup> | 🔶<sup>2</sup> |
| OpenAPI `encoding` object for form bodies                                                                                    |  ✅  | 🟠<sup>3</sup> |       🛑       |
| [Pluggable codecs per media type](/extensions/kubb-labs/plugin-fetch/guides/serialization#encode-request-bodies) (XML, YAML) |  ✅  |       🛑       |       🛑       |
| [Runtime request and response validation](/extensions/kubb-labs/plugin-fetch/guides/error-handling#validation-failures)      |  ✅  | 🔶<sup>4</sup> |       ✅       |
| [Server-sent events](/extensions/kubb-labs/plugin-fetch/guides/server-sent-events)                                           |  ✅  | 🟠<sup>5</sup> |       ✅       |

1. Only orval's `fetch` client reads `style` and `explode`, and only for query parameters.
2. Only for query parameters.
3. orval reads only the `contentType` of an object in a multipart body.
4. orval validates responses with Zod, Valibot, or Effect, and request bodies only in its Angular client. Kubb accepts any Standard Schema validator.
5. Only orval's `fetch` client reads event streams.

## Kubb Studio

[Kubb Studio](https://kubb.studio) is Kubb's web IDE. A runner on your machine runs Kubb and shares the parsed spec only with [`--allow-read-input`](https://kubb.studio/docs/runners/connect-a-project#permissions). The others have no equivalent for:

- Shared team runners.
- [Reviewing changed files](https://kubb.studio/docs/runners/connect-a-project#review-and-save-generated-files) before you save them.
- Editing `kubb.config.ts` in the browser.
- [An installable build per pull request](https://kubb.studio/docs/builds/github-actions).
- A no-install browser trial.

orval has a [playground](https://orval.dev/playground), and HeyAPI a StackBlitz demo.

## When not to use Kubb

- You use only a few endpoints that rarely change.
- You have no OpenAPI spec and won't write one.
- You need another spec format and won't write an adapter.
