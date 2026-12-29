---
layout: doc
title: Kubb FAQ - Production use and compatibility
description: Answers to common questions about Kubb, covering production use, telemetry, compatibility, and generated code.
outline:
  - 2
  - 3
order: 2
navigation:
  title: FAQ
  icon: i-iconoir-help-circle
---

# FAQ

Not here? Ask on [Discord](https://discord.gg/shfBFeczrm) or open a [GitHub issue](https://github.com/kubb-labs/kubb/issues).

::accordion

:::accordion-item{label="Is Kubb production-ready?"}
Yes. The output is plain TypeScript, with no decorators or runtime dependency on Kubb.
:::

:::accordion-item{label="How do I turn off telemetry?"}
Run `kubb telemetry disable`, or set `DO_NOT_TRACK=1` or `KUBB_DISABLE_TELEMETRY=1`. To see what Kubb would send, set `KUBB_TELEMETRY_DEBUG=1`. See [Telemetry](/docs/6.x/reference/telemetry).
:::

:::accordion-item{label="Which Node.js version do I need?"}
Node.js 24.11 or later, or 26. Node.js 25 is not supported. Kubb is ESM only. See [Installation](/docs/6.x/introduction/installation#prerequisites).
:::

:::accordion-item{label="Does Kubb work with TypeScript 7?"}
Yes. Install `typescript@7` and run `tsc` as before.
:::

:::accordion-item{label="Does Kubb run on Bun or Deno?"}
Bun works with no extra setup. Deno is not tested.
:::

:::accordion-item{label="Does Kubb work with JavaScript projects?"}
Yes. Import the generated TypeScript through a bundler such as [Vite](https://vite.dev) or esbuild, or compile it with `tsc`.
:::

:::accordion-item{label="Can I use Kubb with GraphQL?"}
Not out of the box: use [GraphQL Code Generator](https://the-guild.dev/graphql/codegen). A [custom adapter](/docs/6.x/reference/kit/adapters) can read any format, with real work.
:::

:::accordion-item{label="Do I commit generated files to Git?"}
Either works. Commit the output so CI can skip generation, or ignore the output folder and run [`kubb generate`](/docs/6.x/reference/commands/generate) in CI.
:::

:::accordion-item{label="Can Kubb generate during my build or in CI?"}
Yes, with [build tool plugins](/docs/6.x/integrations/build-tools) and [CI builds](https://kubb.studio/docs/builds/publish-from-ci), which publish a package per pull request.
:::

::
