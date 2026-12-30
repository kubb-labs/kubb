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

[orval](https://github.com/orval-labs/orval), [HeyAPI](https://github.com/hey-api/hey-api), and [openapi-typescript](https://github.com/openapi-ts/openapi-typescript) also generate code from OpenAPI specs. Guides for [orval](/docs/6.x/migrate/from-orval), [HeyAPI](/docs/6.x/migrate/from-hey-api), and [openapi-typescript](/docs/6.x/migrate/from-openapi-typescript) switch one output at a time.

> [!WARNING]
> openapi-typescript is unmaintained. Its `openapi-fetch`, `openapi-react-query`, and `openapi-metadata` entered [maintenance mode](https://github.com/openapi-ts/openapi-typescript/discussions/2559) in December 2025, and openapi-typescript followed in September 2026 with [no more updates, security fixes included](https://github.com/openapi-ts/openapi-typescript/issues/2874).

## Speed, CPU time, and memory

Each tool generates types, Zod schemas, and a fetch client from specs of 0.1 to 31 MB. The runs used Kubb 5.41.5, not v6.

- Kubb is fastest on every spec, with one file per generator or several, and ties HeyAPI on the 1.1 MB spec with multiple files.
- With one file per generator, Kubb is 1.3 to 1.9× faster than HeyAPI and uses up to 2.3× less memory.
- With multiple files, Kubb is up to 3.4× faster than orval, but orval uses less CPU on the 1.1 MB spec.
- With one file, orval is within 3% of Kubb on the 1.1 MB and 31 MB specs, with slightly less CPU time and memory on the 31 MB one.

::tool-benchmark
::

::collapsible{name="how we measured, in December 2026"}

- Median of five runs (three on the two largest specs), Node 22, Linux x64, 4 cores.
- kubb 5.41.5 (`plugin-ts` 6.0.14, `plugin-zod` 5.14.2, `plugin-fetch` 6.9.1), `@hey-api/openapi-ts` 0.99.0, orval 8.52.0.
- Synthetic OpenAPI 3.0 specs with 10 to 2,800 resources, validation off in every tool.
- Multiple files: Kubb groups by tag, orval uses `tags-split`, and HeyAPI cannot split output, so its multiple-file numbers repeat its one-file run.

::

## Plugin and feature coverage

Cells checked in December 2026 against orval 8.57.0, HeyAPI 0.99.0, and openapi-typescript 7.13.0. All four read OpenAPI 3.0 and 3.1. ✅ built in, 🟠 partial, 🟡 community or separate package, 🔶 needs extra user code, 🛑 not supported.

| Feature                                                            |      Kubb      |     orval      |     HeyAPI     |   openapi-ts   |
| ------------------------------------------------------------------ | :------------: | :------------: | :------------: | :------------: |
| [OpenAPI 2.0 input](/extensions/kubb-labs/adapter-oas)             |       ✅       |       ✅       |       ✅       | 🛑<sup>1</sup> |
| [OpenAPI 3.2 input](/extensions/kubb-labs/adapter-oas)             | ✅<sup>2</sup> | 🟠<sup>3</sup> | 🛑<sup>4</sup> | 🛑<sup>4</sup> |
| [HTTP client (Axios, Fetch)](/extensions/kubb-labs/plugin-axios)   |       ✅       |       ✅       |       ✅       | 🔶<sup>5</sup> |
| [Ky HTTP client](/extensions/kubb-labs/plugin-ky)                  | ✅<sup>6</sup> | 🔶<sup>7</sup> |       ✅       |       🛑       |
| [React Query hooks](/extensions/kubb-labs/plugin-react-query)      |       ✅       |       ✅       |       ✅       | 🟡<sup>5</sup> |
| [Vue Query composables](/extensions/kubb-labs/plugin-vue-query)    |       ✅       |       ✅       |       ✅       |       🛑       |
| [SWR hooks](/extensions/kubb-labs/plugin-swr)                      |       ✅       |       ✅       | 🛑<sup>8</sup> |       🟡       |
| [Zod validation schemas](/extensions/kubb-labs/plugin-zod)         |       ✅       |       ✅       |       ✅       |       🛑       |
| [Valibot validation schemas](/extensions/kubb-labs/plugin-valibot) | ✅<sup>6</sup> |       ✅       |       ✅       |       🛑       |
| [MSW request handlers](/extensions/kubb-labs/plugin-msw)           |       ✅       |       ✅       | 🟠<sup>8</sup> |       🛑       |
| [Faker.js mock data](/extensions/kubb-labs/plugin-faker)           |       ✅       |       ✅       | 🟠<sup>8</sup> |       🛑       |
| [Cypress E2E tests](/extensions/kubb-labs/plugin-cypress)          |       ✅       |       🛑       |       🛑       |       🛑       |
| [MCP server](/extensions/kubb-labs/plugin-mcp)                     |       ✅       |       ✅       |       🛑       |       🛑       |
| [Redoc API documentation](/extensions/kubb-labs/plugin-redoc)      |       ✅       |       🛑       |       🛑       |       🛑       |
| [Barrel index files](/extensions/kubb-labs/plugin-barrel)          |       ✅       |       ✅       |       ✅       |       🛑       |

1. openapi-typescript 7 reads 3.0 and 3.1 only. Convert 2.0 first, or use version 5.
2. Kubb generates every 3.2 feature we tested: `QUERY`, `additionalOperations`, `querystring` parameters, `itemSchema` for server-sent events and JSON Lines, and `components/mediaTypes`.
3. orval generates `QUERY` and types `itemSchema` for server-sent events. It skips `additionalOperations` and `querystring`, and types JSON Lines items and media type references as `unknown`.
4. HeyAPI and openapi-typescript read 3.2 without an error, but skip `QUERY` and `additionalOperations`, drop `querystring` parameters, and type the other 3.2 features as `unknown`.
5. openapi-typescript generates types only. Clients and hooks come from the `openapi-fetch` and `openapi-react-query` runtimes, both in maintenance mode.
6. `@kubb/plugin-ky` and `@kubb/plugin-valibot` are in beta.
7. orval needs a [custom client](https://orval.dev/docs/guides/custom-client) that calls Ky.
8. HeyAPI ships MSW and Faker plugins that its docs list as in progress, and lists SWR as planned.

## Type safety and response handling

Kubb, orval, and HeyAPI handle multiple 2xx responses, `default` and wildcard (`4xx`, `5xx`) responses, and Zod v4 schemas tied to the types. openapi-typescript has no generated client, so these two tables leave it out.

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

[Configure serialization](/extensions/kubb-labs/plugin-fetch/guides/serialization) describes Kubb's runtime.

| Feature                                                                                                                      | Kubb |     orval      |     HeyAPI     |
| ---------------------------------------------------------------------------------------------------------------------------- | :--: | :------------: | :------------: |
| [Parameter styles from the spec](/extensions/kubb-labs/plugin-fetch/guides/serialization#parameter-styles)                   |  ✅  | 🔶<sup>1</sup> | 🔶<sup>2</sup> |
| OpenAPI `encoding` object for form bodies                                                                                    |  ✅  | 🟠<sup>3</sup> |       🛑       |
| [Pluggable codecs per media type](/extensions/kubb-labs/plugin-fetch/guides/serialization#encode-request-bodies) (XML, YAML) |  ✅  |       🛑       |       🛑       |
| [Runtime request and response validation](/extensions/kubb-labs/plugin-fetch/guides/error-handling#validation-failures)      |  ✅  | 🔶<sup>4</sup> |       ✅       |
| [Server-sent events](/extensions/kubb-labs/plugin-fetch/guides/server-sent-events)                                           |  ✅  | 🟠<sup>5</sup> |       ✅       |

1. Only orval's `fetch` client reads `style` and `explode`, and only for query parameters.
2. HeyAPI reads `style` and `explode` only for query parameters.
3. orval reads only the `contentType` of an object in a multipart body.
4. orval validates responses, with Zod, Valibot, or Effect. Only its Angular client also validates request bodies. Kubb accepts any Standard Schema validator.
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
